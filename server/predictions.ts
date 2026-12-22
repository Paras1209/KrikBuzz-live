import crypto from 'node:crypto';
import { LEADERBOARD_SIZE } from '../src/shared/constants';
import {
  bucketForRuns,
  comparePredictionTarget,
  getPredictionTarget,
} from '../src/shared/domain';
import type {
  Bucket,
  LastBallState,
  LeaderboardEntry,
  PredictionView,
} from '../src/shared/types';
import type { BallService } from './ballService';
import type { DbContext } from './db';
import { AppError } from './errors';

interface PredictionRow {
  id: string;
  user_id: string;
  match_id: string;
  cycle: number;
  innings: 1 | 2;
  over_num: number;
  bucket: Bucket;
  points: number | null;
  actual_runs: number | null;
  scored_at: string | null;
  created_at: string;
}

function mapPrediction(row: PredictionRow): PredictionView {
  return {
    id: row.id,
    matchId: row.match_id,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over_num,
    bucket: row.bucket,
    status: row.scored_at ? 'scored' : 'pending',
    points: row.points,
    actualRuns: row.actual_runs,
    actualBucket: row.actual_runs !== null ? bucketForRuns(row.actual_runs) : null,
    createdAt: row.created_at,
  };
}

export class PredictionService {
  constructor(
    private readonly dbCtx: DbContext,
    private readonly ballService: BallService
  ) {}

  /**
   * Creates a prediction under a write transaction so the target check and insert are atomic (INV-06, INV-07).
   */
  create(
    userId: string,
    matchId: string,
    input: { innings: 1 | 2; over: number; bucket: Bucket }
  ): PredictionView {
    return this.dbCtx.runInTransaction(() => {
      const match = this.ballService.getMatchRow(matchId);
      if (!match) {
        throw new AppError(404, 'NOT_FOUND', `Match "${matchId}" not found.`);
      }

      const last = this.ballService.getLastBallRow(matchId);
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

      const target = getPredictionTarget(lastState, {
        oversPerInnings: match.overs_per_innings,
      });

      const status = comparePredictionTarget(
        { innings: input.innings, over: input.over },
        target,
        lastState
      );

      if (status === 'locked') {
        throw new AppError(
          409,
          'PREDICTION_LOCKED',
          `Over ${input.over + 1} (innings ${input.innings}) has already started or completed.`
        );
      }
      if (status === 'not_open') {
        throw new AppError(
          409,
          'PREDICTION_NOT_OPEN',
          `Predictions are currently open only for innings ${target.innings}, over ${target.over + 1}.`
        );
      }

      const targetCycle = lastState?.matchComplete ? match.cycle + 1 : match.cycle;
      const id = crypto.randomUUID();

      try {
        this.dbCtx.db
          .prepare(
            `INSERT INTO predictions (id, user_id, match_id, cycle, innings, over_num, bucket)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(id, userId, matchId, targetCycle, input.innings, input.over, input.bucket);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('UNIQUE constraint failed')) {
          throw new AppError(
            409,
            'PREDICTION_EXISTS',
            'You have already predicted this over.'
          );
        }
        throw err;
      }

      const row = this.dbCtx.db
        .prepare('SELECT * FROM predictions WHERE id = ?')
        .get(id) as unknown as PredictionRow;
      return mapPrediction(row);
    });
  }

  listForUser(userId: string, matchId: string): PredictionView[] {
    const match = this.ballService.getMatchRow(matchId);
    if (!match) {
      throw new AppError(404, 'NOT_FOUND', `Match "${matchId}" not found.`);
    }
    const rows = this.dbCtx.db
      .prepare(
        `SELECT * FROM predictions
         WHERE user_id = ? AND match_id = ?
         ORDER BY created_at DESC LIMIT 50`
      )
      .all(userId, matchId) as unknown as PredictionRow[];
    return rows.map(mapPrediction);
  }

  getLeaderboard(matchId: string): LeaderboardEntry[] {
    const match = this.ballService.getMatchRow(matchId);
    if (!match) {
      throw new AppError(404, 'NOT_FOUND', `Match "${matchId}" not found.`);
    }

    const rows = this.dbCtx.db
      .prepare(
        `SELECT
           p.user_id AS userId,
           u.name AS name,
           SUM(p.points) AS points,
           COUNT(*) AS predictions,
           SUM(CASE WHEN p.points = 10 THEN 1 ELSE 0 END) AS exact,
           MIN(p.created_at) AS firstAt
         FROM predictions p
         JOIN users u ON u.id = p.user_id
         WHERE p.match_id = ? AND p.scored_at IS NOT NULL
         GROUP BY p.user_id, u.name
         ORDER BY points DESC, exact DESC, firstAt ASC
         LIMIT ?`
      )
      .all(matchId, LEADERBOARD_SIZE) as unknown as Array<{
        userId: string;
        name: string;
        points: number;
        predictions: number;
        exact: number;
      }>;

    return rows.map((r, idx) => ({
      rank: idx + 1,
      userId: r.userId,
      name: r.name,
      points: Number(r.points),
      predictions: Number(r.predictions),
      exact: Number(r.exact),
    }));
  }
}
