import crypto from 'node:crypto';
import { OVER_LEGAL_BALLS, SUMMARY_TIMEOUT_MS } from '../../src/shared/constants';
import { formatOvers, verifyNumbers } from '../../src/shared/domain';
import type { InningsSummary } from '../../src/shared/types';
import type { DbContext } from '../db';
import { matchChannel, type PubSub } from '../pubsub';
import type { LlmClient } from './llmClient';

interface SummaryRow {
  id: string;
  match_id: string;
  cycle: number;
  innings: 1 | 2;
  highlights: string;
  source: 'llm' | 'template';
  created_at: string;
}

export class SummaryService {
  constructor(
    private readonly dbCtx: DbContext,
    private readonly pubsub: PubSub,
    private readonly llm: LlmClient
  ) {}

  listForCycle(matchId: string, cycle: number): InningsSummary[] {
    const rows = this.dbCtx.db
      .prepare(
        `SELECT id, match_id, cycle, innings, highlights, source, created_at
         FROM innings_summaries
         WHERE match_id = ? AND cycle = ?
         ORDER BY innings ASC`
      )
      .all(matchId, cycle) as unknown as SummaryRow[];

    return rows.map((r) => ({
      id: r.id,
      matchId: r.match_id,
      cycle: r.cycle,
      innings: r.innings,
      highlights: JSON.parse(r.highlights) as [string, string, string],
      source: r.source,
      createdAt: r.created_at,
    }));
  }

  async onInningsComplete(matchId: string, cycle: number, innings: 1 | 2): Promise<void> {
    try {
      const exists = this.dbCtx.db
        .prepare(
          `SELECT id FROM innings_summaries WHERE match_id = ? AND cycle = ? AND innings = ?`
        )
        .get(matchId, cycle, innings) as { id: string } | undefined;
      if (exists) return;

      const db = this.dbCtx.db;
      const finalRow = db
        .prepare(
          `SELECT innings_runs, innings_wickets, innings_legal_balls
           FROM balls WHERE match_id = ? AND cycle = ? AND innings = ?
           ORDER BY seq DESC LIMIT 1`
        )
        .get(matchId, cycle, innings) as
        | { innings_runs: number; innings_wickets: number; innings_legal_balls: number }
        | undefined;
      if (!finalRow) return;

      const topBatter = db
        .prepare(
          `SELECT batter, SUM(runs_bat) AS runs, SUM(CASE WHEN legal = 1 THEN 1 ELSE 0 END) AS balls
           FROM balls WHERE match_id = ? AND cycle = ? AND innings = ?
           GROUP BY batter ORDER BY runs DESC, balls ASC LIMIT 1`
        )
        .get(matchId, cycle, innings) as
        | { batter: string; runs: number; balls: number }
        | undefined;

      const topBowler = db
        .prepare(
          `SELECT bowler, COUNT(*) AS wickets
           FROM balls WHERE match_id = ? AND cycle = ? AND innings = ?
             AND wicket_kind IS NOT NULL AND wicket_kind != 'run_out'
           GROUP BY bowler ORDER BY wickets DESC LIMIT 1`
        )
        .get(matchId, cycle, innings) as { bowler: string; wickets: number } | undefined;

      const extrasRow = db
        .prepare(
          `SELECT
             SUM(CASE WHEN runs_bat = 4 THEN 1 ELSE 0 END) AS fours,
             SUM(CASE WHEN runs_bat = 6 THEN 1 ELSE 0 END) AS sixes,
             COALESCE(SUM(extra_runs), 0) AS extras
           FROM balls WHERE match_id = ? AND cycle = ? AND innings = ?`
        )
        .get(matchId, cycle, innings) as {
        fours: number | null;
        sixes: number | null;
        extras: number;
      };

      const overs = formatOvers(finalRow.innings_legal_balls);
      const fours = extrasRow.fours ?? 0;
      const sixes = extrasRow.sixes ?? 0;

      const templates: [string, string, string] = [
        `Innings ${innings} closed at ${finalRow.innings_runs}/${finalRow.innings_wickets} in ${overs} overs.`,
        topBatter
          ? `${topBatter.batter} led the batting with ${topBatter.runs} runs off ${topBatter.balls} balls.`
          : `The innings featured ${fours} fours and ${sixes} sixes.`,
        topBowler
          ? `${topBowler.bowler} took ${topBowler.wickets} wicket${topBowler.wickets === 1 ? '' : 's'}, while the innings included ${fours} fours, ${sixes} sixes, and ${extrasRow.extras} extras.`
          : `The innings included ${fours} fours, ${sixes} sixes, and ${extrasRow.extras} extras.`,
      ];

      let highlights: [string, string, string] = templates;
      let source: 'llm' | 'template' = 'template';

      if (this.llm.isEnabled()) {
        const allowed = new Set<number>([
          innings,
          finalRow.innings_runs,
          finalRow.innings_wickets,
          Math.floor(finalRow.innings_legal_balls / OVER_LEGAL_BALLS),
          finalRow.innings_legal_balls % OVER_LEGAL_BALLS,
          fours,
          sixes,
          extrasRow.extras,
        ]);
        if (topBatter) {
          allowed.add(topBatter.runs);
          allowed.add(topBatter.balls);
        }
        if (topBowler) {
          allowed.add(topBowler.wickets);
        }

        try {
          const text = await this.llm.generateText({
            system:
              'Rewrite these 3 cricket innings highlights into 3 punchy single-line bullet sentences separated by newlines. Keep every number identical to the source facts.',
            prompt: templates.join('\n'),
            timeoutMs: SUMMARY_TIMEOUT_MS,
            priority: 'background',
          });
          const lines = text
            .split('\n')
            .map((l) => l.replace(/^[-*\d.)\s]+/, '').trim())
            .filter(Boolean);
          if (lines.length === 3 && lines.every((l) => verifyNumbers(l, allowed))) {
            highlights = [lines[0], lines[1], lines[2]];
            source = 'llm';
          }
        } catch {
          // Template fallback
        }
      }

      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();

      db.prepare(
        `INSERT OR IGNORE INTO innings_summaries (id, match_id, cycle, innings, highlights, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, matchId, cycle, innings, JSON.stringify(highlights), source, createdAt);

      const summary: InningsSummary = {
        id,
        matchId,
        cycle,
        innings,
        highlights,
        source,
        createdAt,
      };

      await this.pubsub.publish(
        matchChannel(matchId),
        JSON.stringify({ kind: 'innings_summary', payload: { type: 'innings_summary', summary } })
      );
    } catch {
      // Never propagate summary errors onto the live ball path
    }
  }
}
