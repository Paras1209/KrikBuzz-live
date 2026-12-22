import { formatBallTemplateCommentary } from '../shared/domain';
import type { Ball, InningsSummary } from '../shared/types';
import { EmptyState } from './StateFeedback';

function outcomeLabel(ball: Ball): { text: string; tone: string } {
  if (ball.wicket) {
    return { text: 'W', tone: 'bg-red-700 text-white' };
  }
  if (ball.runsBat === 6) {
    return { text: '6', tone: 'bg-amber-600 text-white' };
  }
  if (ball.runsBat === 4) {
    return { text: '4', tone: 'bg-emerald-700 text-white' };
  }
  if (ball.extras.type === 'wide') {
    return { text: 'WD', tone: 'bg-slate-200 text-slate-800' };
  }
  if (ball.extras.type === 'no_ball') {
    return { text: 'NB', tone: 'bg-slate-200 text-slate-800' };
  }
  if (ball.extras.type === 'bye') {
    return { text: `${ball.extras.runs}B`, tone: 'bg-slate-100 text-slate-700' };
  }
  if (ball.extras.type === 'leg_bye') {
    return { text: `${ball.extras.runs}LB`, tone: 'bg-slate-100 text-slate-700' };
  }
  if (ball.totalRuns === 0) {
    return { text: '0', tone: 'bg-slate-100 text-slate-500' };
  }
  return { text: String(ball.totalRuns), tone: 'bg-slate-900 text-white' };
}

function deliverySummary(ball: Ball): string {
  if (ball.wicket) {
    return `OUT · ${ball.wicket.kind.replace('_', ' ')}`;
  }
  if (ball.extras.type === 'wide') {
    return `Wide (+${ball.extras.runs})`;
  }
  if (ball.extras.type === 'no_ball') {
    return ball.runsBat > 0 ? `No-ball + ${ball.runsBat} run${ball.runsBat === 1 ? '' : 's'}` : 'No-ball (+1)';
  }
  if (ball.extras.type === 'bye' || ball.extras.type === 'leg_bye') {
    const label = ball.extras.type === 'bye' ? 'bye' : 'leg-bye';
    return `${ball.extras.runs} ${label}${ball.extras.runs === 1 ? '' : 's'}`;
  }
  if (ball.runsBat === 6) return 'Six';
  if (ball.runsBat === 4) return 'Four';
  if (ball.runsBat === 0) return 'Dot ball';
  return `${ball.runsBat} run${ball.runsBat === 1 ? '' : 's'}`;
}

export function BallFeed({
  balls,
  inningsSummaries,
}: {
  balls: Ball[];
  inningsSummaries: InningsSummary[];
}) {
  const newestFirst = [...balls].reverse();

  if (newestFirst.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white">
        <EmptyState
          title="No deliveries yet"
          description="The next delivery will appear here automatically as soon as play begins."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* G2 Innings summaries for current cycle */}
      {inningsSummaries.length > 0 ? (
        <div className="space-y-3">
          {inningsSummaries.map((summary) => (
            <article
              key={summary.id}
              className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2 text-xs text-emerald-900">
                <h2 className="font-semibold">Innings {summary.innings} summary</h2>
                <span className="text-emerald-700/80">
                  {summary.source === 'llm' ? 'AI recap' : 'Match recap'}
                </span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-sm leading-relaxed text-slate-800">
                {summary.highlights.map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-0.5 font-[family-name:var(--font-mono)] text-xs font-medium text-emerald-700 tabular-nums">
                      0{i + 1}.
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      ) : null}

      <section
        aria-label="Ball-by-ball commentary"
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Ball-by-ball feed</h2>
          <span className="font-[family-name:var(--font-mono)] text-xs text-slate-500 tabular-nums">
            {newestFirst.length} recent
          </span>
        </div>

        <ol className="divide-y divide-slate-100" aria-live="polite" aria-relevant="additions">
          {newestFirst.map((ball, index) => {
            const outcome = outcomeLabel(ball);
            return (
              <li
                key={ball.seq}
                className={`px-5 py-4 ${index === 0 ? 'animate-ball-in bg-slate-50/60' : 'bg-white'}`}
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex flex-col items-center gap-1.5 shrink-0 pt-0.5">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg font-[family-name:var(--font-mono)] text-xs font-semibold tabular-nums ${outcome.tone}`}
                    >
                      {outcome.text}
                    </span>
                    <span className="font-[family-name:var(--font-mono)] text-[11px] font-medium text-slate-500 tabular-nums">
                      {ball.ballLabel}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-900">
                        {ball.bowler} to {ball.batter}
                      </span>
                      <span className="font-[family-name:var(--font-mono)] tabular-nums">
                        {ball.scoreboard.runs}/{ball.scoreboard.wickets} · Innings {ball.innings}
                      </span>
                    </div>

                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {deliverySummary(ball)}
                    </p>

                    <p className="mt-1 text-sm leading-relaxed text-slate-600">
                      {ball.commentary ?? formatBallTemplateCommentary(ball)}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
