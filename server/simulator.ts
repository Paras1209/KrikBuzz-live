import {
  BOWLERS_PER_TEAM,
  DEMO_MATCH_ID,
  OVER_LEGAL_BALLS,
  SIM_WARM_START_BALLS,
  TEAM_A_PLAYERS,
  TEAM_B_PLAYERS,
} from '../src/shared/constants';
import { isLegalDelivery } from '../src/shared/domain';
import type { Delivery, WicketKind } from '../src/shared/types';
import type { BallService } from './ballService';
import type { ServerConfig } from './config';
import type { SimCreaseState } from './db';

/** Simple deterministic Mulberry32 PRNG when SIM_SEED is set. */
function createSeededRng(seedStr: string | null): () => number {
  if (!seedStr) return Math.random;
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = (h >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GeneratedStep {
  delivery: Delivery;
  nextCrease: SimCreaseState;
}

/**
 * Pure delivery generator following SPEC §3 and ARCHITECTURE §10 outcome distribution.
 */
export function generateDelivery(
  params: {
    innings: 1 | 2;
    over: number;
    legalInOver: number;
    crease: SimCreaseState;
  },
  rng: () => number
): GeneratedStep {
  const battingTeam = params.innings === 1 ? TEAM_A_PLAYERS : TEAM_B_PLAYERS;
  const bowlingTeam = params.innings === 1 ? TEAM_B_PLAYERS : TEAM_A_PLAYERS;

  const strikerIdx = Math.min(params.crease.strikerIdx, battingTeam.length - 1);
  const nonStrikerIdx = Math.min(params.crease.nonStrikerIdx, battingTeam.length - 1);
  let nextBatterIdx = params.crease.nextBatterIdx;

  const batter = battingTeam[strikerIdx];
  // Last N players bowl, rotated by over % N.
  const bowlerPool = Math.max(1, Math.min(BOWLERS_PER_TEAM, bowlingTeam.length));
  const bowlerIdx = bowlingTeam.length - bowlerPool + (params.over % bowlerPool);
  const bowler = bowlingTeam[bowlerIdx];

  const roll = rng();
  let delivery: Delivery;

  if (roll < 0.34) {
    delivery = { batter, bowler, runsBat: 0, extras: { type: null, runs: 0 }, wicket: null };
  } else if (roll < 0.59) {
    delivery = { batter, bowler, runsBat: 1, extras: { type: null, runs: 0 }, wicket: null };
  } else if (roll < 0.67) {
    delivery = { batter, bowler, runsBat: 2, extras: { type: null, runs: 0 }, wicket: null };
  } else if (roll < 0.685) {
    delivery = { batter, bowler, runsBat: 3, extras: { type: null, runs: 0 }, wicket: null };
  } else if (roll < 0.805) {
    delivery = { batter, bowler, runsBat: 4, extras: { type: null, runs: 0 }, wicket: null };
  } else if (roll < 0.86) {
    delivery = { batter, bowler, runsBat: 6, extras: { type: null, runs: 0 }, wicket: null };
  } else if (roll < 0.905) {
    // Wide
    delivery = { batter, bowler, runsBat: 0, extras: { type: 'wide', runs: 1 }, wicket: null };
  } else if (roll < 0.925) {
    // No-ball (occasionally with runs off the bat)
    const nbBat = rng() < 0.35 ? 4 : rng() < 0.6 ? 1 : 0;
    delivery = {
      batter,
      bowler,
      runsBat: nbBat,
      extras: { type: 'no_ball', runs: 1 },
      wicket: null,
    };
  } else if (roll < 0.945) {
    // Bye or leg-bye
    const type = rng() < 0.5 ? 'bye' : 'leg_bye';
    const extraRuns = rng() < 0.7 ? 1 : 2;
    delivery = { batter, bowler, runsBat: 0, extras: { type, runs: extraRuns }, wicket: null };
  } else {
    // Wicket on legal delivery
    const kinds: WicketKind[] = ['bowled', 'caught', 'lbw', 'run_out', 'stumped'];
    const kind = kinds[Math.floor(rng() * kinds.length)];
    delivery = {
      batter,
      bowler,
      runsBat: 0,
      extras: { type: null, runs: 0 },
      wicket: { kind, playerOut: batter },
    };
  }

  let nextStriker = strikerIdx;
  let nextNonStriker = nonStrikerIdx;

  if (delivery.wicket) {
    if (nextBatterIdx < battingTeam.length) {
      nextStriker = nextBatterIdx;
      nextBatterIdx += 1;
    }
  } else {
    const runsThatSwap =
      delivery.extras.type === 'bye' || delivery.extras.type === 'leg_bye'
        ? delivery.extras.runs
        : delivery.runsBat;
    if (runsThatSwap % 2 === 1) {
      nextStriker = nonStrikerIdx;
      nextNonStriker = strikerIdx;
    }
  }

  const legal = isLegalDelivery(delivery);
  if (legal && params.legalInOver + 1 >= OVER_LEGAL_BALLS) {
    // Swap strike at end of over
    const tmp = nextStriker;
    nextStriker = nextNonStriker;
    nextNonStriker = tmp;
  }

  return {
    delivery,
    nextCrease: {
      strikerIdx: nextStriker,
      nonStrikerIdx: nextNonStriker,
      nextBatterIdx,
    },
  };
}

export class MatchSimulator {
  private readonly rng: () => number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private ticking = false;
  private nextTargetAt = 0;

  constructor(
    private readonly ballService: BallService,
    private readonly config: ServerConfig
  ) {
    this.rng = createSeededRng(config.simSeed);
  }

  async emitBalls(matchId: string, count: number): Promise<{ emitted: number; lastSeq: number }> {
    let lastSeq = 0;
    for (let i = 0; i < count; i++) {
      const match = this.ballService.getMatchRow(matchId);
      if (!match) {
        throw new Error(`Match "${matchId}" not found.`);
      }
      const last = this.ballService.getLastBallRow(matchId);

      let innings: 1 | 2 = 1;
      let over = 0;
      let legalInOver = 0;
      let crease: SimCreaseState = { strikerIdx: 0, nonStrikerIdx: 1, nextBatterIdx: 2 };

      try {
        const parsed = JSON.parse(match.sim_state) as Partial<SimCreaseState>;
        if (
          typeof parsed.strikerIdx === 'number' &&
          typeof parsed.nonStrikerIdx === 'number' &&
          typeof parsed.nextBatterIdx === 'number'
        ) {
          crease = {
            strikerIdx: parsed.strikerIdx,
            nonStrikerIdx: parsed.nonStrikerIdx,
            nextBatterIdx: parsed.nextBatterIdx,
          };
        }
      } catch {
        // Fallback to opening pair
      }

      if (!last || last.match_complete === 1) {
        innings = 1;
        over = 0;
        legalInOver = 0;
        crease = { strikerIdx: 0, nonStrikerIdx: 1, nextBatterIdx: 2 };
      } else if (last.innings_complete === 1) {
        innings = 2;
        over = 0;
        legalInOver = 0;
        crease = { strikerIdx: 0, nonStrikerIdx: 1, nextBatterIdx: 2 };
      } else {
        innings = last.innings;
        over = Math.floor(last.innings_legal_balls / OVER_LEGAL_BALLS);
        legalInOver = last.innings_legal_balls % OVER_LEGAL_BALLS;
      }

      const step = generateDelivery({ innings, over, legalInOver, crease }, this.rng);
      const res = await this.ballService.appendBall(matchId, step.delivery, step.nextCrease);
      lastSeq = res.ball.seq;
    }

    return { emitted: count, lastSeq };
  }

  /** Ensures the demo match starts with a small realistic opener so first visitors see a live scorecard immediately. */
  async ensureWarmStart(): Promise<void> {
    const match = this.ballService.getMatchRow(DEMO_MATCH_ID);
    if (!match || match.last_seq > 0) return;
    await this.emitBalls(DEMO_MATCH_ID, SIM_WARM_START_BALLS);
  }

  start(): void {
    if (!this.config.simEnabled || this.running) return;
    this.running = true;
    this.nextTargetAt = Date.now() + this.config.simBallIntervalMs;
    this.scheduleNext();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(): void {
    if (!this.running) return;
    const delay = Math.max(200, this.nextTargetAt - Date.now());
    this.timer = setTimeout(async () => {
      if (!this.running) return;
      if (!this.ticking) {
        this.ticking = true;
        try {
          await this.emitBalls(DEMO_MATCH_ID, 1);
        } catch (err) {
          console.error('[simulator] tick error:', err instanceof Error ? err.message : err);
        } finally {
          this.ticking = false;
        }
      }
      this.nextTargetAt = Math.max(
        Date.now() + 200,
        this.nextTargetAt + this.config.simBallIntervalMs
      );
      this.scheduleNext();
    }, delay);
  }
}
