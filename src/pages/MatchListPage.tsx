import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { SIM_DEFAULT_INTERVAL_MS } from '../shared/constants';
import type { MatchSummary } from '../shared/types';
import { api } from '../lib/api';
import { Link } from '../lib/router';
import { loadCachedMatches, saveCachedMatches } from '../lib/offlineCache';
import { EmptyState, ErrorState, LoadingState } from '../components/StateFeedback';

const HERO_IMAGE = '/src/assets/images/cricket_stadium_hero_1797872553958.jpg';

export function MatchListPage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [usingCached, setUsingCached] = useState(false);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listMatches();
      setMatches(res.matches);
      setUsingCached(false);
      saveCachedMatches(res.matches);
    } catch (err) {
      const cached = loadCachedMatches();
      if (cached && cached.matches.length > 0) {
        setMatches(cached.matches);
        setUsingCached(true);
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load matches.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
    const interval = window.setInterval(() => {
      if (!navigator.onLine) return;
      void api
        .listMatches()
        .then((res) => {
          setMatches(res.matches);
          setUsingCached(false);
          saveCachedMatches(res.matches);
        })
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(interval);
  }, [loadMatches]);

  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Editorial Stadium Hero Banner */}
      <section className="skeuo-console relative overflow-hidden text-white">
        {!imgFailed ? (
          <img
            src={HERO_IMAGE}
            alt="Floodlit cricket stadium at dusk ready for a live match"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-[260px] w-full object-cover object-center sm:h-[320px]"
          />
        ) : (
          <div className="h-[260px] w-full bg-gradient-to-br from-[#0B1220] via-slate-900 to-emerald-950 sm:h-[320px]" />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0B1220]/95 via-[#0B1220]/55 to-[#0B1220]/20"
          aria-hidden="true"
        />
        <div className="hero-dark-overlay absolute inset-0 flex flex-col justify-end p-6 sm:p-10">
          <div className="max-w-2xl">
            <h1 className="font-[family-name:var(--font-display)] text-4xl font-bold leading-tight tracking-normal text-white [text-wrap:balance] sm:text-5xl">
              Every ball, every fan, the exact second it happens
            </h1>
            <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-slate-200 sm:text-base">
              Real-time cricket match centre with automatic reconnect replay, over-by-over predictions, moderated fan chat, and grounded match commentary.
            </p>
          </div>
        </div>
      </section>

      {/* Live Match Directory */}
      <section className="mt-8" aria-label="Live matches">
        <div className="flex items-baseline justify-between border-b border-white/10 pb-3">
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold tracking-normal text-white">
            Live now
          </h2>
          <span className="text-xs font-medium text-slate-400 tabular-nums">
            {usingCached ? 'Saved offline · ' : ''}
            {matches.length} active {matches.length === 1 ? 'match' : 'matches'}
          </span>
        </div>

        <div className="mt-5">
          {loading ? (
            <LoadingState label="Loading live matches..." />
          ) : error ? (
            <ErrorState message={error} onRetry={() => void loadMatches()} />
          ) : matches.length === 0 ? (
            <EmptyState
              title="No matches live right now"
              description="Check back shortly for the next simulated demo match."
            />
          ) : (
            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {matches.map((m) => {
                const batting = !m.scoreboard || m.scoreboard.innings === 1 ? m.teamA : m.teamB;
                const bowling = !m.scoreboard || m.scoreboard.innings === 1 ? m.teamB : m.teamA;
                return (
                  <article
                    key={m.id}
                    className="glass-card flex flex-col justify-between p-6 transition-transform duration-150 hover:-translate-y-0.5 md:col-span-2 lg:col-span-2"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-300">
                        <span className="font-semibold text-emerald-400">Live</span>
                        <span aria-hidden="true">·</span>
                        <span>{m.oversPerInnings}-over demo format</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Cycle {m.cycle}</span>
                      </div>

                      <h3 className="mt-2 font-[family-name:var(--font-display)] text-2xl font-bold tracking-normal text-white sm:text-3xl">
                        {batting} <span className="font-normal text-slate-400">vs</span> {bowling}
                      </h3>

                      <div className="skeuo-readout mt-5 flex flex-wrap items-baseline gap-x-6 gap-y-2 px-4 py-3.5">
                        <div className="font-[family-name:var(--font-mono)] text-3xl font-bold text-white tabular-nums">
                          {m.scoreboard ? `${m.scoreboard.runs}/${m.scoreboard.wickets}` : '0/0'}
                        </div>
                        <div className="font-[family-name:var(--font-mono)] text-sm text-slate-300 tabular-nums">
                          {m.scoreboard ? m.scoreboard.overs : '0.0'} / {m.oversPerInnings}.0 ov
                        </div>
                        <div className="font-[family-name:var(--font-mono)] text-sm text-emerald-300 tabular-nums">
                          CRR {m.scoreboard ? m.scoreboard.runRate.toFixed(2) : '0.00'}
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 flex items-center justify-between gap-4">
                      <span className="text-xs text-slate-400 tabular-nums">
                        Ball seq #{m.lastSeq} · Open pick: Inn {m.predictionTarget.innings}, Over {m.predictionTarget.over + 1}
                      </span>
                      <Link
                        to={`/match/${encodeURIComponent(m.id)}`}
                        className="skeuo-btn-primary inline-flex min-h-[44px] items-center gap-2 px-5 text-xs font-semibold whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                      >
                        Watch live
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                );
              })}

              {/* Concise feature overview card filling desktop 3-col balance */}
              <aside className="glass-card flex flex-col justify-between p-6">
                <div>
                  <h3 className="text-sm font-semibold text-white">Built for match day</h3>
                  <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-300">
                    <li>Sub-second WebSocket updates with ordered replay if your signal drops.</li>
                    <li>Predict run buckets before every over to climb the live leaderboard.</li>
                    <li>Moderated fan chat and grounded match Q&A backed strictly by recorded data.</li>
                  </ul>
                </div>
                <p className="mt-6 text-xs text-slate-400">
                  Demo match loops continuously with a new delivery every{' '}
                  {Number((SIM_DEFAULT_INTERVAL_MS / 1000).toFixed(1))} seconds.
                </p>
              </aside>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
