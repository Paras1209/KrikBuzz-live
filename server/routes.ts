import { Router, type NextFunction, type Response } from 'express';
import { ZodError } from 'zod';
import { AUTH_RATE_LIMIT } from '../src/shared/constants';
import {
  askSchema,
  ballsQuerySchema,
  chatSchema,
  loginSchema,
  predictionSchema,
  signupSchema,
  simulateSchema,
} from '../src/shared/schemas';
import type { AuthService, AuthenticatedRequest } from './auth';
import type { AskService } from './ai/ask';
import type { SummaryService } from './ai/summary';
import type { BallService } from './ballService';
import type { ChatService } from './chat';
import { AppError } from './errors';
import type { PredictionService } from './predictions';
import type { RateLimiter } from './rateLimiter';
import type { MatchSimulator } from './simulator';

function parseOrThrow<T>(
  parser: { parse: (val: unknown) => T },
  data: unknown
): T {
  try {
    return parser.parse(data);
  } catch (err) {
    if (err instanceof ZodError) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid request payload.', {
        details: err.issues.map((i) => ({
          path: i.path.join('.') || 'body',
          issue: i.message,
        })),
      });
    }
    throw err;
  }
}

export function createApiRouter(deps: {
  auth: AuthService;
  balls: BallService;
  predictions: PredictionService;
  chat: ChatService;
  ask: AskService;
  summaries: SummaryService;
  simulator: MatchSimulator;
  rateLimiter: RateLimiter;
}): Router {
  const router = Router();

  const asyncHandler =
    (fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void> | void) =>
    (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      Promise.resolve(fn(req, res, next)).catch(next);
    };

  const authLimit = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    try {
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const routeKey = req.path;
      const rl = await deps.rateLimiter.consume(
        `rl:auth:${ip}:${routeKey}`,
        AUTH_RATE_LIMIT.limit,
        AUTH_RATE_LIMIT.windowMs
      );
      if (!rl.allowed) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many authentication attempts. Try again soon.', {
          retryAfterSec: Math.max(1, Math.ceil(rl.retryAfterMs / 1000)),
        });
      }
      next();
    } catch (err) {
      next(err);
    }
  };

  // 1. Health check (exact contract)
  router.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // 2. Auth signup
  router.post(
    '/auth/signup',
    authLimit,
    asyncHandler((req, res) => {
      const input = parseOrThrow(signupSchema, req.body);
      const result = deps.auth.signup(input);
      res.status(201).json(result);
    })
  );

  // 3. Auth login
  router.post(
    '/auth/login',
    authLimit,
    asyncHandler((req, res) => {
      const input = parseOrThrow(loginSchema, req.body);
      const result = deps.auth.login(input);
      res.json(result);
    })
  );

  // 4. Auth me
  router.get('/auth/me', deps.auth.requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // 5. List matches
  router.get(
    '/matches',
    asyncHandler((_req, res) => {
      res.json({ matches: deps.balls.listMatches() });
    })
  );

  // 6. Match detail + innings summaries for current cycle
  router.get(
    '/matches/:id',
    asyncHandler((req, res) => {
      const id = String(req.params.id);
      const match = deps.balls.getMatchSummary(id);
      const inningsSummaries = deps.summaries.listForCycle(id, match.cycle);
      res.json({ match, inningsSummaries });
    })
  );

  // 7. Replay balls after seq
  router.get(
    '/matches/:id/balls',
    asyncHandler((req, res) => {
      const id = String(req.params.id);
      const query = parseOrThrow(ballsQuerySchema, req.query);
      const data = deps.balls.listSince(id, query.since, query.limit);
      res.json(data);
    })
  );

  // 8. Create prediction (locked transaction)
  router.post(
    '/matches/:id/predictions',
    deps.auth.requireAuth,
    asyncHandler((req, res) => {
      const id = String(req.params.id);
      const input = parseOrThrow(predictionSchema, req.body);
      const prediction = deps.predictions.create(req.user!.id, id, input);
      res.status(201).json({ prediction });
    })
  );

  // 9. Caller's predictions
  router.get(
    '/matches/:id/predictions/me',
    deps.auth.requireAuth,
    asyncHandler((req, res) => {
      const id = String(req.params.id);
      res.json({ predictions: deps.predictions.listForUser(req.user!.id, id) });
    })
  );

  // 10. Leaderboard
  router.get(
    '/matches/:id/leaderboard',
    asyncHandler((req, res) => {
      const id = String(req.params.id);
      res.json({ leaderboard: deps.predictions.getLeaderboard(id) });
    })
  );

  // 11. Post chat (rate limit + AI moderation + fan-out)
  router.post(
    '/matches/:id/chat',
    deps.auth.requireAuth,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const input = parseOrThrow(chatSchema, req.body);
      const message = await deps.chat.post(req.user!.id, id, input.text);
      res.status(201).json({ message });
    })
  );

  // 12. Chat history
  router.get(
    '/matches/:id/chat',
    asyncHandler((req, res) => {
      const id = String(req.params.id);
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
      const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : 50;
      res.json({ messages: deps.chat.list(id, limit) });
    })
  );

  // 13. Ask the match (grounded SQL + refusal)
  router.post(
    '/matches/:id/ask',
    deps.auth.requireAuth,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const input = parseOrThrow(askSchema, req.body);
      const result = await deps.ask.answer(req.user!.id, id, input.question);
      res.json(result);
    })
  );

  // 14. Admin-only simulate
  router.post(
    '/matches/:id/simulate',
    deps.auth.requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const input = parseOrThrow(simulateSchema, body);
      const exists = deps.balls.getMatchRow(id);
      if (!exists) {
        throw new AppError(404, 'NOT_FOUND', `Match "${id}" not found.`);
      }
      const result = await deps.simulator.emitBalls(id, input.balls);
      res.json(result);
    })
  );

  return router;
}
