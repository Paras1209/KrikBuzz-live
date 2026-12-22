import crypto from 'node:crypto';
import { CHAT_RATE_LIMIT } from '../src/shared/constants';
import type { ChatMessage } from '../src/shared/types';
import type { BallService } from './ballService';
import type { DbContext } from './db';
import { AppError } from './errors';
import { matchChannel, type PubSub } from './pubsub';
import type { RateLimiter } from './rateLimiter';
import type { ModerationService } from './ai/moderation';

interface ChatRow {
  id: string;
  match_id: string;
  user_id: string;
  name: string;
  text: string;
  created_at: string;
}

export class ChatService {
  constructor(
    private readonly dbCtx: DbContext,
    private readonly ballService: BallService,
    private readonly rateLimiter: RateLimiter,
    private readonly moderation: ModerationService,
    private readonly pubsub: PubSub
  ) {}

  async post(userId: string, matchId: string, text: string): Promise<ChatMessage> {
    const match = this.ballService.getMatchRow(matchId);
    if (!match) {
      throw new AppError(404, 'NOT_FOUND', `Match "${matchId}" not found.`);
    }

    // Rate limit runs before moderation so abusive spam cannot drain LLM quota (INV-11, T-M5-08).
    const rl = await this.rateLimiter.consume(
      `rl:chat:${matchId}:${userId}`,
      CHAT_RATE_LIMIT.limit,
      CHAT_RATE_LIMIT.windowMs
    );
    if (!rl.allowed) {
      const retryAfterSec = Math.max(1, Math.ceil(rl.retryAfterMs / 1000));
      throw new AppError(
        429,
        'RATE_LIMITED',
        `You are sending messages too fast. Try again in ${retryAfterSec}s.`,
        { retryAfterSec }
      );
    }

    const mod = await this.moderation.check(text);
    if (!mod.allowed) {
      // Blocked messages are never stored, broadcast, or logged with raw text (INV-11, INV-15).
      console.info(
        JSON.stringify({ event: 'chat_blocked', matchId, category: mod.category ?? 'abuse' })
      );
      throw new AppError(
        422,
        'MESSAGE_BLOCKED',
        'Message blocked by moderation. Keep chat respectful and match-focused.'
      );
    }

    const id = crypto.randomUUID();
    const trimmed = text.trim();
    const createdAt = new Date().toISOString();

    this.dbCtx.db
      .prepare(
        `INSERT INTO chat_messages (id, match_id, user_id, text, created_at) VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, matchId, userId, trimmed, createdAt);

    const userRow = this.dbCtx.db
      .prepare(`SELECT name FROM users WHERE id = ?`)
      .get(userId) as { name: string };

    const message: ChatMessage = {
      id,
      matchId,
      userId,
      name: userRow.name,
      text: trimmed,
      createdAt,
    };

    await this.pubsub.publish(
      matchChannel(matchId),
      JSON.stringify({ kind: 'chat', payload: { type: 'chat', message } })
    );

    return message;
  }

  list(matchId: string, limit: number): ChatMessage[] {
    const match = this.ballService.getMatchRow(matchId);
    if (!match) {
      throw new AppError(404, 'NOT_FOUND', `Match "${matchId}" not found.`);
    }
    const capped = Math.max(1, Math.min(limit, 100));
    const rows = this.dbCtx.db
      .prepare(
        `SELECT c.id, c.match_id, c.user_id, u.name, c.text, c.created_at
         FROM chat_messages c
         JOIN users u ON u.id = c.user_id
         WHERE c.match_id = ?
         ORDER BY c.created_at DESC
         LIMIT ?`
      )
      .all(matchId, capped) as unknown as ChatRow[];

    return rows.reverse().map((r) => ({
      id: r.id,
      matchId: r.match_id,
      userId: r.user_id,
      name: r.name,
      text: r.text,
      createdAt: r.created_at,
    }));
  }
}
