import { Trophy } from 'lucide-react';
import type { LeaderboardEntry } from '../shared/types';
import { EmptyState } from './StateFeedback';

export function LeaderboardPanel({
  entries,
  currentUserId,
}: {
  entries: LeaderboardEntry[];
  currentUserId?: string;
}) {
  return (
    <section
      aria-label="Prediction leaderboard"
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
    >
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-600" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-slate-900">Leaderboard</h2>
        </div>
        <span className="text-xs text-slate-500 tabular-nums">Top {entries.length || 50}</span>
      </div>

      {entries.length === 0 ? (
        <EmptyState
          title="No scored predictions yet"
          description="Make a prediction before the next over. Rankings update automatically when each over ends."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-medium text-slate-500">
              <tr>
                <th scope="col" className="py-2.5 pl-5 pr-2 w-12">Rank</th>
                <th scope="col" className="py-2.5 px-2">Fan</th>
                <th scope="col" className="py-2.5 px-2 text-right">Exact</th>
                <th scope="col" className="py-2.5 pl-2 pr-5 text-right">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {entries.map((entry) => {
                const isMe = currentUserId && entry.userId === currentUserId;
                return (
                  <tr
                    key={entry.userId}
                    className={isMe ? 'bg-emerald-50/60' : 'bg-white'}
                  >
                    <td className="py-3 pl-5 pr-2 font-[family-name:var(--font-mono)] text-xs font-semibold text-slate-500 tabular-nums">
                      #{entry.rank}
                    </td>
                    <td className="py-3 px-2 font-medium text-slate-900">
                      {entry.name}
                      {isMe ? (
                        <span className="ml-1.5 text-xs font-normal text-emerald-700">(you)</span>
                      ) : null}
                    </td>
                    <td className="py-3 px-2 text-right font-[family-name:var(--font-mono)] text-xs text-slate-500 tabular-nums">
                      {entry.exact}/{entry.predictions}
                    </td>
                    <td className="py-3 pl-2 pr-5 text-right font-[family-name:var(--font-mono)] text-sm font-semibold text-slate-950 tabular-nums">
                      {entry.points}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
