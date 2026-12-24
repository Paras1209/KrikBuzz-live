import {
  buildAllowedNumbersFromBall,
  formatBallTemplateCommentary,
  verifyNumbers,
} from '../../src/shared/domain';
import type { Ball } from '../../src/shared/types';
import type { BallService } from '../ballService';
import { matchChannel, type PubSub } from '../pubsub';
import type { LlmClient } from './llmClient';

const DEFAULT_MIN_INTERVAL_MS = 10_000;

export function buildSingleBallPrompt(ball: Ball): string {
  // Grounded strictly to THIS ball's fields only (M6-AC1, ARCHITECTURE §9).
  const payload = {
    ballLabel: ball.ballLabel,
    innings: ball.innings,
    batter: ball.batter,
    bowler: ball.bowler,
    runsBat: ball.runsBat,
    extras: ball.extras,
    wicket: ball.wicket,
    totalRuns: ball.totalRuns,
    score: `${ball.scoreboard.runs}/${ball.scoreboard.wickets}`,
  };
  return `Write ONE crisp, lively cricket commentary sentence (max 140 chars, single line, no quotes, no hashtags, no emojis) describing ONLY this delivery:\n${JSON.stringify(payload)}`;
}

/**
 * Rate-paced async commentary generator so AI never blocks the live ball feed (INV-09)
 * and reserves interactive Gemini quota for live chat moderation and Ask the match.
 */
export class CommentaryService {
  private active = false;
  private nextLlmAllowedAt = 0;

  constructor(
    private readonly llm: LlmClient,
    private readonly ballService: BallService,
    private readonly pubsub: PubSub,
    private readonly timeoutMs: number,
    private readonly minIntervalMs: number = DEFAULT_MIN_INTERVAL_MS
  ) {}

  enqueue(ball: Ball): void {
    try {
      const now = Date.now();
      if (!this.llm.isEnabled() || this.active || now < this.nextLlmAllowedAt) {
        const text = formatBallTemplateCommentary(ball);
        this.persistAndPublish(ball, text, 'template');
        return;
      }

      this.active = true;
      this.nextLlmAllowedAt = now + this.minIntervalMs;
      void this.processBall(ball).finally(() => {
        this.active = false;
      });
    } catch {
      const text = formatBallTemplateCommentary(ball);
      this.persistAndPublish(ball, text, 'template');
    }
  }

  private async processBall(ball: Ball): Promise<void> {
    let text = formatBallTemplateCommentary(ball);
    let source: 'llm' | 'template' = 'template';

    if (this.llm.isEnabled()) {
      try {
        const raw = await this.llm.generateText({
          system:
            'You are a concise cricket broadcaster. Produce exactly ONE plain-text line describing the given delivery. Never invent stats, player names, or numbers not present in the JSON data.',
          prompt: buildSingleBallPrompt(ball),
          timeoutMs: this.timeoutMs,
          priority: 'background',
        });

        const cleaned = raw.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
        const allowedNumbers = buildAllowedNumbersFromBall(ball);
        const singleLine = !raw.includes('\n');
        const validLen = cleaned.length > 0 && cleaned.length <= 160;
        const numbersOk = verifyNumbers(cleaned, allowedNumbers);

        if (singleLine && validLen && numbersOk) {
          text = cleaned;
          source = 'llm';
        }
      } catch {
        // Template fallback guarantees every ball ends with single-line commentary (INV-09).
      }
    }

    this.persistAndPublish(ball, text, source);
  }

  private persistAndPublish(ball: Ball, text: string, source: 'llm' | 'template'): void {
    try {
      this.ballService.saveCommentary(ball.matchId, ball.seq, text, source);
      void this.pubsub.publish(
        matchChannel(ball.matchId),
        JSON.stringify({
          kind: 'commentary',
          payload: {
            type: 'commentary',
            matchId: ball.matchId,
            seq: ball.seq,
            text,
            source,
          },
        })
      );
    } catch {
      // Never propagate commentary errors
    }
  }
}
