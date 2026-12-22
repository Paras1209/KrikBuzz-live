import {
  BALLS_PAGE_MAX,
  OVER_LEGAL_BALLS,
} from '../src/shared/constants';
import {
  applyDelivery,
  bucketForRuns,
  formatOvers,
  getPredictionTarget,
  isLegalDelivery,
  isValidDelivery,
  scorePrediction,
  toScoreboard,
} from '../src/shared/domain';
import type {
  Ball,
  Bucket,
  Delivery,
  ExtraType,
  InningsState,
  LastBallState,
  LeaderboardEntry,
  MatchSummary,
  PredictionTarget,
  WicketKind,
} from '../src/shared/types';
import type { DbContext, SimCreaseState } from './db';
import { AppError } from './errors';
import { matchChannel, type PubSub } from './pubsub';

export interface BallRow {
  match_id: string;
  seq: number;
  cycle: number;
  innings: 1 | 2;
  over_num: number;
  ball_in_over: number;
  legal: number;
  batter: string;
  bowler: string;
  runs_bat: number;
  extra_type: ExtraType | null;
  extra_runs: number;
  wicket_kind: WicketKind | null;
  player_out: string | null;
  total_runs: number;
  innings_runs: number;
  innings_wickets: number;
  innings_legal_balls: number;
  innings_complete: number;
  match_complete: number;
  target: number | null;
  commentary: string | null;
  commentary_source: 'llm' | 'template' | null;
  ts: number;
}

export interface MatchRow {
  id: string;
  title: string;
  team_a: string;
  team_b: string;
  overs_per_innings: number;
  cycle: number;
  last_seq: number;
  sim_state: string;
}

export function mapBallRow(row: BallRow, oversPerInnings: number): Ball {
  const scoreboard = toScoreboard({
    innings: row.innings,
    runs: row.innings_runs,
    wickets: row.innings_wickets,
    legalBalls: row.innings_legal_balls,
    target: row.target,
    oversPerInnings,
    inningsComplete: row.innings_complete === 1,
    matchComplete: row.match_complete === 1,
  });

  const lastState: LastBallState = {
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    inningsComplete: row.innings_complete === 1,
    matchComplete: row.match_complete === 1,
  };

  return {
    type: 'ball',
    seq: row.seq,
    matchId: row.match_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    ballInOver: row.ball_in_over,
    ballLabel: `${row.over_num}.${row.ball_in_over}`,
    legal: row.legal === 1,
    batter: row.batter,
    bowler: row.bowler,
    runsBat: row.runs_bat,
    extras: { type: row.extra_type, runs: row.extra_runs },
    wicket:
      row.wicket_kind && row.player_out
        ? { kind: row.wicket_kind, playerOut: row.player_out }
        : null,
    totalRuns: row.total_runs,
    scoreboard,
    predictionTarget: getPredictionTarget(lastState, { oversPerInnings }),
    commentary: row.commentary,
    commentarySource: row.commentary_source,
    ts: row.ts,
  };
}

export interface AppendBallResult {
  ball: Ball;
  overScored: {
    cycle: number;
    innings: 1 | 2;
    over: number;
    runs: number;
    bucket: Bucket;
  } | null;
  inningsEnded: { cycle: number; innings: 1 | 2 } | null;
  leaderboardUpdated: LeaderboardEntry[] | null;
}

export class BallService {
  private onCommentary?: (ball: Ball) => void;
  private onInningsComplete?: (matchId: string, cycle: number, innings: 1 | 2) => void;
  private leaderboardProvider?: (matchId: string) => LeaderboardEntry[];

  constructor(
    private readonly dbCtx: DbContext,
    private readonly pubsub: PubSub
  ) {}

  setHooks(hooks: {
    onCommentary?: (ball: Ball) => void;
    onInningsComplete?: (matchId: string, cycle: number, innings: 1 | 2) => void;
    leaderboardProvider?: (matchId: string) => LeaderboardEntry[];
  }): void {
    this.onCommentary = hooks.onCommentary;
    this.onInningsComplete = hooks.onInningsComplete;
    this.leaderboardProvider = hooks.leaderboardProvider;
  }

  getMatchRow(matchId: string): MatchRow | null {
    const row = this.dbCtx.db
      .prepare(
        'SELECT id, title, team_a, team_b, overs_per_innings, cycle, last_seq, sim_state FROM matches WHERE id = ?'
      )
      .get(matchId) as MatchRow | undefined;
    return row ?? null;
  }

  getLastBallRow(matchId: string): BallRow | null {
    const row = this.dbCtx.db
      .prepare(
        `SELECT * FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 1`
      )
      .get(matchId) as BallRow | undefined;
    return row ?? null;
  }

  listMatches(): MatchSummary[] {
    const rows = this.dbCtx.db
      .prepare(
        'SELECT id, title, team_a, team_b, overs_per_innings, cycle, last_seq, sim_state FROM matches ORDER BY id ASC'
      )
      .all() as unknown as MatchRow[];
    return rows.map((row) => this.buildMatchSummary(row));
  }

  getMatchSummary(matchId: string): MatchSummary {
    const row = this.getMatchRow(matchId);
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', `Match "${matchId}" not found.`);
    }
    return this.buildMatchSummary(row);
  }

  private buildMatchSummary(row: MatchRow): MatchSummary {
    const last = this.getLastBallRow(row.id);
    const lastState: LastBallState | null = last
      ? {
          cycle: last.cycle,
          innings: last.innings,
          over: last.over_num,
          ballInOver: last.ball_in_over,
          inningsComplete: last.innings_complete === 1,
          matchComplete: last.match_complete === 1,
        }
      : null;

    const scoreboard = last
      ? mapBallRow(last, row.overs_per_innings).scoreboard
      : null;

    const predictionTarget: PredictionTarget = getPredictionTarget(lastState, {
      oversPerInnings: row.overs_per_innings,
    });

    return {
      id: row.id,
      title: row.title,
      teamA: row.team_a,
      teamB: row.team_b,
      status: 'live',
      lastSeq: row.last_seq,
      cycle: row.cycle,
      oversPerInnings: row.overs_per_innings,
      scoreboard,
      predictionTarget,
    };
  }

  listSince(matchId: string, since: number, limit: number): { balls: Ball[]; hasMore: boolean } {
    const match = this.getMatchRow(matchId);
    if (!match) {
      throw new AppError(404, 'NOT_FOUND', `Match "${matchId}" not found.`);
    }
    const capped = Math.max(1, Math.min(limit, BALLS_PAGE_MAX));
    const rows = this.dbCtx.db
      .prepare(
        `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`
      )
      .all(matchId, since, capped + 1) as unknown as BallRow[];

    const hasMore = rows.length > capped;
    const slice = hasMore ? rows.slice(0, capped) : rows;
    return {
      balls: slice.map((r) => mapBallRow(r, match.overs_per_innings)),
      hasMore,
    };
  }

  listRecent(matchId: string, count: number): Ball[] {
    const match = this.getMatchRow(matchId);
    if (!match) return [];
    const rows = this.dbCtx.db
      .prepare(`SELECT * FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT ?`)
      .all(matchId, count) as unknown as BallRow[];
    return rows.reverse().map((r) => mapBallRow(r, match.overs_per_innings));
  }

  /**
   * Appends a delivery atomically inside a BEGIN IMMEDIATE transaction.
   * Assigns gapless seq (INV-01), computes cumulative scoreboard (INV-02..04),
   * scores completed overs (INV-08), updates crease state, then publishes AFTER commit.
   */
  async appendBall(
    matchId: string,
    delivery: Delivery,
    nextCreaseState?: SimCreaseState
  ): Promise<AppendBallResult> {
    if (!isValidDelivery(delivery)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid delivery combination.');
    }

    const txResult = this.dbCtx.runInTransaction(() => {
      const match = this.getMatchRow(matchId);
      if (!match) {
        throw new AppError(404, 'NOT_FOUND', `Match "${matchId}" not found.`);
      }

      const last = this.getLastBallRow(matchId);
      let cycle = match.cycle;
      let prevState: InningsState;
      let over = 0;

      if (!last) {
        prevState = {
          innings: 1,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          target: null,
          oversPerInnings: match.overs_per_innings,
          inningsComplete: false,
          matchComplete: false,
        };
        over = 0;
      } else if (last.match_complete === 1) {
        // Loop forever into next cycle immediately without pausing (ADR-016, INV-13).
        cycle = last.cycle + 1;
        prevState = {
          innings: 1,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          target: null,
          oversPerInnings: match.overs_per_innings,
          inningsComplete: false,
          matchComplete: false,
        };
        over = 0;
      } else if (last.innings_complete === 1) {
        prevState = {
          innings: 2,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          target: last.innings_runs + 1,
          oversPerInnings: match.overs_per_innings,
          inningsComplete: false,
          matchComplete: false,
        };
        over = 0;
      } else {
        prevState = {
          innings: last.innings,
          runs: last.innings_runs,
          wickets: last.innings_wickets,
          legalBalls: last.innings_legal_balls,
          target: last.target,
          oversPerInnings: match.overs_per_innings,
          inningsComplete: false,
          matchComplete: false,
        };
        over = Math.floor(last.innings_legal_balls / OVER_LEGAL_BALLS);
      }

      const legal = isLegalDelivery(delivery);
      const nextState = applyDelivery(prevState, delivery);
      const totalRuns = delivery.runsBat + delivery.extras.runs;
      const legalInCurrentOver = legal
        ? (prevState.legalBalls % OVER_LEGAL_BALLS) + 1
        : prevState.legalBalls % OVER_LEGAL_BALLS;
      const seq = match.last_seq + 1;
      const ts = Date.now();

      this.dbCtx.db
        .prepare(
          `INSERT INTO balls (
            match_id, seq, cycle, innings, over_num, ball_in_over, legal,
            batter, bowler, runs_bat, extra_type, extra_runs,
            wicket_kind, player_out, total_runs,
            innings_runs, innings_wickets, innings_legal_balls,
            innings_complete, match_complete, target, ts
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          matchId,
          seq,
          cycle,
          nextState.innings,
          over,
          legalInCurrentOver,
          legal ? 1 : 0,
          delivery.batter,
          delivery.bowler,
          delivery.runsBat,
          delivery.extras.type,
          delivery.extras.runs,
          delivery.wicket ? delivery.wicket.kind : null,
          delivery.wicket ? delivery.wicket.playerOut : null,
          totalRuns,
          nextState.runs,
          nextState.wickets,
          nextState.legalBalls,
          nextState.inningsComplete ? 1 : 0,
          nextState.matchComplete ? 1 : 0,
          nextState.target,
          ts
        );

      const creaseJson = nextCreaseState ? JSON.stringify(nextCreaseState) : match.sim_state;
      this.dbCtx.db
        .prepare(`UPDATE matches SET last_seq = ?, cycle = ?, sim_state = ? WHERE id = ?`)
        .run(seq, cycle, creaseJson, matchId);

      // Score predictions if this delivery finished the over (final legal ball) or the innings.
      let overScored: AppendBallResult['overScored'] = null;
      const overFinished = legalInCurrentOver === OVER_LEGAL_BALLS || nextState.inningsComplete;
      if (overFinished) {
        const overAgg = this.dbCtx.db
          .prepare(
            `SELECT COALESCE(SUM(total_runs), 0) AS runs FROM balls
             WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ?`
          )
          .get(matchId, cycle, nextState.innings, over) as { runs: number };
        const actualRuns = overAgg.runs;
        const actualBucket = bucketForRuns(actualRuns);
        const unscored = this.dbCtx.db
          .prepare(
            `SELECT id, bucket FROM predictions
             WHERE match_id = ? AND cycle = ? AND innings = ? AND over_num = ? AND scored_at IS NULL`
          )
          .all(matchId, cycle, nextState.innings, over) as unknown as Array<{
            id: string;
            bucket: Bucket;
          }>;

        const nowIso = new Date().toISOString();
        const updatePred = this.dbCtx.db.prepare(
          `UPDATE predictions SET points = ?, actual_runs = ?, scored_at = ? WHERE id = ? AND scored_at IS NULL`
        );
        for (const p of unscored) {
          const pts = scorePrediction(p.bucket, actualBucket);
          updatePred.run(pts, actualRuns, nowIso, p.id);
        }

        overScored = {
          cycle,
          innings: nextState.innings,
          over,
          runs: actualRuns,
          bucket: actualBucket,
        };
      }

      const lastState: LastBallState = {
        cycle,
        innings: nextState.innings,
        over,
        ballInOver: legalInCurrentOver,
        inningsComplete: nextState.inningsComplete,
        matchComplete: nextState.matchComplete,
      };

      const ball: Ball = {
        type: 'ball',
        seq,
        matchId,
        cycle,
        innings: nextState.innings,
        over,
        ballInOver: legalInCurrentOver,
        ballLabel: `${over}.${legalInCurrentOver}`,
        legal,
        batter: delivery.batter,
        bowler: delivery.bowler,
        runsBat: delivery.runsBat,
        extras: { type: delivery.extras.type, runs: delivery.extras.runs },
        wicket: delivery.wicket,
        totalRuns,
        scoreboard: {
          ...toScoreboard(nextState),
          overs: formatOvers(nextState.legalBalls),
        },
        predictionTarget: getPredictionTarget(lastState, {
          oversPerInnings: match.overs_per_innings,
        }),
        commentary: null,
        commentarySource: null,
        ts,
      };

      const inningsEnded = nextState.inningsComplete
        ? { cycle, innings: nextState.innings }
        : null;

      return { ball, overScored, inningsEnded };
    });

    // Publish ball immediately AFTER commit so live path never waits on AI (INV-09).
    await this.pubsub.publish(
      matchChannel(matchId),
      JSON.stringify({ kind: 'ball', payload: txResult.ball })
    );

    let leaderboardUpdated: LeaderboardEntry[] | null = null;
    if (txResult.overScored) {
      await this.pubsub.publish(
        matchChannel(matchId),
        JSON.stringify({
          kind: 'over_scored',
          payload: {
            type: 'over_scored',
            matchId,
            ...txResult.overScored,
          },
        })
      );

      if (this.leaderboardProvider) {
        leaderboardUpdated = this.leaderboardProvider(matchId);
        await this.pubsub.publish(
          matchChannel(matchId),
          JSON.stringify({
            kind: 'leaderboard',
            payload: {
              type: 'leaderboard',
              matchId,
              leaderboard: leaderboardUpdated,
            },
          })
        );
      }
    }

    // Fire-and-forget commentary generation.
    if (this.onCommentary) {
      this.onCommentary(txResult.ball);
    }

    // Fire-and-forget innings summary generation (G2).
    if (txResult.inningsEnded && this.onInningsComplete) {
      this.onInningsComplete(
        matchId,
        txResult.inningsEnded.cycle,
        txResult.inningsEnded.innings
      );
    }

    return { ...txResult, leaderboardUpdated };
  }

  saveCommentary(
    matchId: string,
    seq: number,
    text: string,
    source: 'llm' | 'template'
  ): void {
    this.dbCtx.db
      .prepare(`UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?`)
      .run(text, source, matchId, seq);
  }
}
