import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { MAX_BODY_BYTES } from './src/shared/constants';
import { AuthService } from './server/auth';
import { AskService } from './server/ai/ask';
import { CommentaryService } from './server/ai/commentary';
import { GeminiLlmClient } from './server/ai/llmClient';
import { ModerationService } from './server/ai/moderation';
import {
  FallbackLlmClient,
  NvidiaDecisionClient,
  NvidiaNimClient,
  NvidiaSafetyGuard,
} from './server/ai/nvidiaClient';
import { SummaryService } from './server/ai/summary';
import { BallService } from './server/ballService';
import { ChatService } from './server/chat';
import { loadConfig } from './server/config';
import { initDatabase } from './server/db';
import { AppError } from './server/errors';
import { PredictionService } from './server/predictions';
import { InMemoryPubSub } from './server/pubsub';
import { InMemoryRateLimiter } from './server/rateLimiter';
import { RealtimeHub } from './server/realtimeHub';
import { createApiRouter } from './server/routes';
import { MatchSimulator } from './server/simulator';

async function bootstrap() {
  const config = loadConfig();
  const dbCtx = initDatabase(config);
  const pubsub = new InMemoryPubSub();
  const rateLimiter = new InMemoryRateLimiter();
  const geminiLlm = new GeminiLlmClient(config.geminiApiKey, config.geminiModel);
  const nvidiaFast = new NvidiaNimClient({
    apiKey: config.nvidiaApiKey,
    model: config.nvidiaCommentaryModel,
    disableThinking: true,
    maxTokens: 200,
  });
  const nvidiaBolt = new NvidiaNimClient({
    apiKey: config.nvidiaApiKey,
    model: config.nvidiaCommentaryFallbackModel,
    maxTokens: 200,
  });
  const nvidiaSuper = new NvidiaNimClient({
    apiKey: config.nvidiaApiKey,
    model: config.nvidiaSummaryModel,
    disableThinking: true,
    maxTokens: 320,
  });
  const nvidiaSafety = new NvidiaSafetyGuard(config.nvidiaApiKey, config.nvidiaSafetyModel);
  const nvidiaDecision = new NvidiaDecisionClient(config.nvidiaApiKey, config.nvidiaDecisionModel);

  const commentaryLlm = new FallbackLlmClient([
    { name: config.nvidiaCommentaryModel, client: nvidiaFast },
    { name: config.nvidiaCommentaryFallbackModel, client: nvidiaBolt },
    { name: config.geminiModel, client: geminiLlm },
  ]);
  const summaryLlm = new FallbackLlmClient([
    { name: config.nvidiaSummaryModel, client: nvidiaSuper },
    { name: config.nvidiaCommentaryModel, client: nvidiaFast },
    { name: config.geminiModel, client: geminiLlm },
  ]);
  const interactiveLlm = new FallbackLlmClient([
    { name: config.nvidiaCommentaryModel, client: nvidiaFast },
    { name: config.nvidiaCommentaryFallbackModel, client: nvidiaBolt },
    { name: config.geminiModel, client: geminiLlm },
  ]);

  const authService = new AuthService(dbCtx, config);
  const ballService = new BallService(dbCtx, pubsub);
  const predictionService = new PredictionService(dbCtx, ballService);
  const moderationService = new ModerationService(
    interactiveLlm,
    config.moderationTimeoutMs,
    nvidiaSafety
  );
  const commentaryService = new CommentaryService(
    commentaryLlm,
    ballService,
    pubsub,
    config.commentaryTimeoutMs,
    config.nvidiaApiKey ? 3_500 : 10_000
  );
  const summaryService = new SummaryService(dbCtx, pubsub, summaryLlm);
  const chatService = new ChatService(
    dbCtx,
    ballService,
    rateLimiter,
    moderationService,
    pubsub
  );
  const askService = new AskService(
    dbCtx,
    ballService,
    predictionService,
    rateLimiter,
    interactiveLlm,
    config.askTimeoutMs,
    nvidiaDecision
  );

  ballService.setHooks({
    onCommentary: (ball) => commentaryService.enqueue(ball),
    onInningsComplete: (matchId, cycle, innings) => {
      void summaryService.onInningsComplete(matchId, cycle, innings);
    },
    leaderboardProvider: (matchId) => predictionService.getLeaderboard(matchId),
  });

  const simulator = new MatchSimulator(ballService, config);

  const app = express();
  app.set('trust proxy', 1);

  // Request ID header
  app.use((req, res, next) => {
    const incoming = req.header('X-Request-Id');
    const id = incoming && incoming.length <= 64 ? incoming : crypto.randomUUID();
    res.setHeader('X-Request-Id', id);
    next();
  });

  // Security headers (iframe-safe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Strict CORS allow-list (never wildcard on authenticated routes)
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Request-Id');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Strict 10 KB body limit (A-15)
  app.use(express.json({ limit: MAX_BODY_BYTES }));

  // Handle oversized body error cleanly
  app.use((err: unknown, _req: Request, _res: Response, next: NextFunction) => {
    if (
      err &&
      typeof err === 'object' &&
      'type' in err &&
      (err as { type?: string }).type === 'entity.too.large'
    ) {
      next(new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 10 KB limit.'));
      return;
    }
    if (err instanceof SyntaxError && 'status' in err) {
      next(new AppError(400, 'VALIDATION_ERROR', 'Malformed JSON body.'));
      return;
    }
    next(err);
  });

  app.use(
    '/api',
    createApiRouter({
      auth: authService,
      balls: ballService,
      predictions: predictionService,
      chat: chatService,
      ask: askService,
      summaries: summaryService,
      simulator,
      rateLimiter,
    })
  );

  // Unknown API routes -> JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: { code: 'NOT_FOUND', message: 'API route not found.' },
    });
  });

  // Central error handler (uniform envelope, never leak stack or SQL)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      if (err.retryAfterSec !== undefined) {
        res.setHeader('Retry-After', String(err.retryAfterSec));
      }
      res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
      return;
    }
    console.error('[api] unhandled error:', err instanceof Error ? err.message : 'unknown');
    res.status(500).json({
      error: { code: 'INTERNAL', message: 'An unexpected error occurred.' },
    });
  });

  const server = http.createServer(app);
  const hub = new RealtimeHub(server, ballService, pubsub);

  if (config.nodeEnv !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-vite-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs') || id.endsWith('/@vite/client')) {
              return code
                .replaceAll('await wsTransport.connect(handlers);', '/* Vite HMR WS disabled */')
                .replace('wsTransport.send(data);', '/* Vite HMR send disabled */')
                .replace('await wsTransport.disconnect();', '/* Vite HMR disconnect disabled */');
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  await simulator.ensureWarmStart();
  simulator.start();

  server.listen(config.port, '0.0.0.0', () => {
    console.log(
      JSON.stringify({
        event: 'server_started',
        port: config.port,
        simEnabled: config.simEnabled,
        simIntervalMs: config.simBallIntervalMs,
        llmEnabled: commentaryLlm.isEnabled(),
        nvidiaEnabled: Boolean(config.nvidiaApiKey),
        geminiEnabled: geminiLlm.isEnabled(),
        activeProviders: commentaryLlm.getActiveProviderNames(),
      })
    );
  });

  const shutdown = async () => {
    simulator.stop();
    await hub.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[boot] fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
