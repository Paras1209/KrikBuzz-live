import {
  BUCKETS,
  OVER_LEGAL_BALLS,
  POINTS_ADJACENT,
  POINTS_EXACT,
  WICKETS_PER_INNINGS,
} from './constants';
import type {
  Bucket,
  Delivery,
  InningsState,
  LastBallState,
  PredictionTarget,
  Scoreboard,
} from './types';

export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  const overs = Math.floor(safe / OVER_LEGAL_BALLS);
  const balls = safe % OVER_LEGAL_BALLS;
  return `${overs}.${balls}`;
}

export function computeRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Math.round((runs / (legalBalls / OVER_LEGAL_BALLS)) * 100) / 100;
}

export function bucketForRuns(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predicted: Bucket, actual: Bucket): 0 | 3 | 10 {
  const pIdx = BUCKETS.indexOf(predicted);
  const aIdx = BUCKETS.indexOf(actual);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return POINTS_EXACT;
  if (diff === 1) return POINTS_ADJACENT;
  return 0;
}

export function isLegalDelivery(d: Pick<Delivery, 'extras'>): boolean {
  return d.extras.type !== 'wide' && d.extras.type !== 'no_ball';
}

export function isValidDelivery(d: Delivery): boolean {
  if (!d.batter || !d.bowler) return false;
  if (!Number.isInteger(d.runsBat) || d.runsBat < 0 || d.runsBat > 6) return false;
  if (!Number.isInteger(d.extras.runs) || d.extras.runs < 0) return false;

  if (d.extras.type === 'wide') {
    if (d.runsBat !== 0 || d.extras.runs < 1) return false;
    if (d.wicket && d.wicket.kind !== 'run_out' && d.wicket.kind !== 'stumped') return false;
  } else if (d.extras.type === 'no_ball') {
    if (d.extras.runs < 1) return false;
    if (d.wicket && d.wicket.kind !== 'run_out') return false;
  } else if (d.extras.type === 'bye' || d.extras.type === 'leg_bye') {
    if (d.runsBat !== 0 || d.extras.runs < 1 || d.extras.runs > 4) return false;
    if (d.wicket && d.wicket.kind !== 'run_out') return false;
  } else {
    if (d.extras.runs !== 0) return false;
  }

  return true;
}

export function applyDelivery(prev: InningsState, d: Delivery): InningsState {
  const totalRuns = d.runsBat + d.extras.runs;
  const legal = isLegalDelivery(d);
  const runs = prev.runs + totalRuns;
  const wickets = prev.wickets + (d.wicket ? 1 : 0);
  const legalBalls = prev.legalBalls + (legal ? 1 : 0);
  const maxLegalBalls = prev.oversPerInnings * OVER_LEGAL_BALLS;

  const targetPassed = prev.innings === 2 && prev.target !== null && runs >= prev.target;
  const inningsComplete =
    wickets >= WICKETS_PER_INNINGS || legalBalls >= maxLegalBalls || targetPassed;
  const matchComplete = prev.innings === 2 && inningsComplete;

  return {
    innings: prev.innings,
    runs,
    wickets,
    legalBalls,
    target: prev.target,
    oversPerInnings: prev.oversPerInnings,
    inningsComplete,
    matchComplete,
  };
}

export function toScoreboard(state: InningsState): Scoreboard {
  return {
    innings: state.innings,
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    overs: formatOvers(state.legalBalls),
    runRate: computeRunRate(state.runs, state.legalBalls),
    target: state.target,
    inningsComplete: state.inningsComplete,
    matchComplete: state.matchComplete,
  };
}

export function getPredictionTarget(
  last: LastBallState | null,
  cfg: { oversPerInnings: number }
): PredictionTarget {
  if (!last) {
    return { innings: 1, over: 0 };
  }

  if (last.matchComplete) {
    // Next cycle starts immediately with innings 1, over 0 (ADR-018)
    return { innings: 1, over: 0 };
  }

  if (last.inningsComplete) {
    return { innings: 2, over: 0 };
  }

  // If the current over just completed (6 legal balls), target is the over AFTER the next one
  // so fans always predict a future over that has not yet started (or rolling to innings 2 / next cycle).
  const overInProgress = last.over;
  const nextOver = overInProgress + 1;

  if (nextOver >= cfg.oversPerInnings) {
    if (last.innings === 1) {
      return { innings: 2, over: 0 };
    }
    return { innings: 1, over: 0 };
  }

  return { innings: last.innings, over: nextOver };
}

/**
 * Verifies every numeric token inside text appears in the allowed set.
 * Ignores ordinal suffixes attached to allowed numbers (e.g., "1st", "3rd").
 * Handles decimals like "8.50" by checking both exact float and string-normalized forms.
 */
export function verifyNumbers(text: string, allowed: ReadonlySet<number>): boolean {
  const matches = text.match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0) return true;

  for (const token of matches) {
    const num = Number(token);
    if (!Number.isFinite(num)) return false;

    if (allowed.has(num)) continue;

    // Also allow rounded-match for run rates like 6.00 vs 6
    let matched = false;
    for (const a of allowed) {
      if (Math.abs(a - num) < 0.005) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }

  return true;
}

export function buildAllowedNumbersFromBall(ball: {
  over: number;
  ballInOver: number;
  runsBat: number;
  extras: { runs: number };
  totalRuns: number;
  scoreboard: Scoreboard;
}): Set<number> {
  const allowed = new Set<number>([
    ball.over,
    ball.over + 1,
    ball.ballInOver,
    ball.runsBat,
    ball.extras.runs,
    ball.totalRuns,
    ball.scoreboard.runs,
    ball.scoreboard.wickets,
    ball.scoreboard.legalBalls,
    ball.scoreboard.runRate,
    ball.scoreboard.innings,
    OVER_LEGAL_BALLS,
  ]);
  if (ball.scoreboard.target !== null) {
    allowed.add(ball.scoreboard.target);
    allowed.add(Math.max(0, ball.scoreboard.target - ball.scoreboard.runs));
  }
  return allowed;
}

export function comparePredictionTarget(
  req: { innings: 1 | 2; over: number },
  target: PredictionTarget,
  lastBall: LastBallState | null
): 'open' | 'locked' | 'not_open' {
  if (req.innings === target.innings && req.over === target.over) {
    return 'open';
  }

  // If match just finished, target wraps to (1, 0) for next cycle; any request for current finished match is locked.
  if (lastBall?.matchComplete) {
    return 'locked';
  }

  if (req.innings < target.innings) return 'locked';
  if (req.innings === target.innings && req.over < target.over) return 'locked';
  return 'not_open';
}

export function formatBallTemplateCommentary(ball: {
  ballLabel: string;
  batter: string;
  bowler: string;
  runsBat: number;
  extras: { type: string | null; runs: number };
  wicket: { kind: string; playerOut: string } | null;
  totalRuns: number;
}): string {
  if (ball.wicket) {
    const kindLabel = ball.wicket.kind.replace('_', ' ');
    return `${ball.ballLabel} WICKET! ${ball.wicket.playerOut} out (${kindLabel}), bowled by ${ball.bowler}.`;
  }
  if (ball.extras.type === 'wide') {
    return `${ball.ballLabel} Wide from ${ball.bowler}, ${ball.extras.runs} extra added to the total.`;
  }
  if (ball.extras.type === 'no_ball') {
    const batNote = ball.runsBat > 0 ? ` and ${ball.runsBat} off the bat` : '';
    return `${ball.ballLabel} No-ball by ${ball.bowler}, ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}${batNote}.`;
  }
  if (ball.extras.type === 'bye' || ball.extras.type === 'leg_bye') {
    const label = ball.extras.type === 'bye' ? 'bye' : 'leg-bye';
    return `${ball.ballLabel} ${ball.extras.runs} ${label}${ball.extras.runs === 1 ? '' : 's'} taken off ${ball.bowler}.`;
  }
  if (ball.runsBat === 6) {
    return `${ball.ballLabel} SIX! ${ball.batter} sends ${ball.bowler} over the rope for 6.`;
  }
  if (ball.runsBat === 4) {
    return `${ball.ballLabel} FOUR! ${ball.batter} finds the boundary off ${ball.bowler} for 4.`;
  }
  if (ball.runsBat === 0) {
    return `${ball.ballLabel} Dot ball from ${ball.bowler} to ${ball.batter}, no run.`;
  }
  return `${ball.ballLabel} ${ball.batter} takes ${ball.runsBat} run${ball.runsBat === 1 ? '' : 's'} off ${ball.bowler}.`;
}
