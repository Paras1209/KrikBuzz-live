import {
  buildAllowedNumbersFromBall,
  formatBallTemplateCommentary,
  verifyNumbers,
} from '../../src/shared/domain';
import type { Ball } from '../../src/shared/types';
import type { BallService } from '../ballService';
import { matchChannel, type PubSub } from '../pubsub';
import type { LlmClient } from './llmClient';

const MAX_CONCURRENCY = 4;
const MAX_PENDING = 200;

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
 * Bounded async commentary queue so AI never blocks or delays the live ball feed (INV-09).
 */
export class CommentaryService {
  private readonly queue: Ball[] = [];
  private active = 0;

  constructor(
    private readonly llm: LlmClient,
    private readonly ballService: BallService,
    private readonly pubsub: PubSub,
    private readonly timeoutMs: number
  ) {}

  enqueue(ball: Ball): void {
    try {
      if (!this.llm.isEnabled() || this.queue.length >= MAX_PENDING) {
        const text = formatBallTemplateCommentary(ball);
        this.persistAndPublish(ball, text, 'template');
        return;
      }
      this.queue.push(ball);
      this.drain();
    } catch {
      const text = formatBallTemplateCommentary(ball);
      this.persistAndPublish(ball, text, 'template');
    }
  }

  private drain(): void {
    while (this.active < MAX_CONCURRENCY && this.queue.length > 0) {
      const ball = this.queue.shift();
      if (!ball) break;
      this.active += 1;
      void this.processBall(ball).finally(() => {
        this.active -= 1;
        this.drain();
      });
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
        // Silent template fallback guarantees every ball ends with commentary (INV-09).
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
