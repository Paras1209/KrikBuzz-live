import { useEffect, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  HelpCircle,
  MessageSquare,
  Target,
  Trophy,
} from 'lucide-react';
import type { User } from '../shared/types';
import { Link } from '../lib/router';
import { useMatchSocket } from '../lib/useMatchSocket';
import { AskPanel } from '../components/AskPanel';
import { BallFeed } from '../components/BallFeed';
import { ChatPanel } from '../components/ChatPanel';
import { LeaderboardPanel } from '../components/LeaderboardPanel';
import { PredictionPanel } from '../components/PredictionPanel';
import { Scoreboard } from '../components/Scoreboard';
import { ErrorState, LoadingState } from '../components/StateFeedback';

type MobileTab = 'feed' | 'predict' | 'board' | 'chat' | 'ask';
type SideTab = 'predict' | 'board' | 'chat' | 'ask';

const MOBILE_TABS: Array<{ id: MobileTab; label: string; icon: typeof Activity }> = [
  { id: 'feed', label: 'Feed', icon: Activity },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'board', label: 'Board', icon: Trophy },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask', icon: HelpCircle },
];

const SIDE_TABS: Array<{ id: SideTab; label: string }> = [
  { id: 'predict', label: 'Predict' },
  { id: 'board', label: 'Board' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isDesktop;
}

export function MatchPage({
  matchId,
  user,
}: {
  matchId: string;
  user: User | null;
}) {
  const live = useMatchSocket(matchId);
  const isDesktop = useIsDesktop();
  const [mobileTab, setMobileTab] = useState<MobileTab>('feed');
  const [sideTab, setSideTab] = useState<SideTab>('predict');

  function handleTabKeyDown(
    e: React.KeyboardEvent,
    tabs: Array<{ id: string }>,
    current: string,
    select: (id: string) => void
  ) {
    const idx = tabs.findIndex((t) => t.id === current);
    if (idx === -1) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      select(tabs[(idx + 1) % tabs.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      select(tabs[(idx - 1 + tabs.length) % tabs.length].id);
    }
  }

  function renderSideContent(tab: SideTab) {
    if (!live.match) return null;
    if (tab === 'predict') {
      return (
        <PredictionPanel
          matchId={matchId}
          cycle={live.match.cycle}
          target={live.predictionTarget}
          user={user}
          lastOverScoredAt={live.lastOverScoredAt}
        />
      );
    }
    if (tab === 'board') {
      return <LeaderboardPanel entries={live.leaderboard} currentUserId={user?.id} />;
    }
    if (tab === 'chat') {
      return <ChatPanel matchId={matchId} messages={live.chatMessages} user={user} />;
    }
    return <AskPanel matchId={matchId} user={user} />;
  }

  return (
    <main className="mx-auto max-w-7xl px-4 py-5 pb-12 sm:px-6 sm:py-6">
      <div className="mb-3">
        <Link
          to="/"
          className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-slate-600 transition-colors hover:text-slate-950"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          All matches
        </Link>
      </div>

      {live.loading ? (
        <LoadingState label="Connecting to live match..." />
      ) : live.error || !live.match ? (
        <div className="rounded-2xl border border-slate-200 bg-white">
          <ErrorState message={live.error ?? 'Match not found.'} onRetry={() => void live.retry()} />
        </div>
      ) : (
        <div className="space-y-5">
          <Scoreboard
            match={live.match}
            scoreboard={live.scoreboard}
            status={live.status}
            recentBalls={live.balls}
          />

          {isDesktop ? (
            <div className="grid grid-cols-12 items-start gap-6">
              <div className="col-span-7">
                <BallFeed balls={live.balls} inningsSummaries={live.inningsSummaries} />
              </div>

              <div className="col-span-5 sticky top-20 space-y-4">
                <div
                  role="tablist"
                  aria-label="Match panels"
                  className="grid grid-cols-4 gap-1 rounded-xl bg-slate-200/70 p-1"
                >
                  {SIDE_TABS.map((tab) => {
                    const active = sideTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSideTab(tab.id)}
                        onKeyDown={(e) =>
                          handleTabKeyDown(e, SIDE_TABS, sideTab, (id) =>
                            setSideTab(id as SideTab)
                          )
                        }
                        className={`min-h-[40px] rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                          active
                            ? 'bg-white text-slate-950 shadow-sm'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
                {renderSideContent(sideTab)}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div
                role="tablist"
                aria-label="Match sections"
                className="grid grid-cols-5 gap-1 rounded-xl bg-slate-200/70 p-1"
              >
                {MOBILE_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = mobileTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMobileTab(tab.id)}
                      onKeyDown={(e) =>
                        handleTabKeyDown(e, MOBILE_TABS, mobileTab, (id) =>
                          setMobileTab(id as MobileTab)
                        )
                      }
                      className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                        active ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {mobileTab === 'feed' ? (
                <BallFeed balls={live.balls} inningsSummaries={live.inningsSummaries} />
              ) : (
                renderSideContent(mobileTab)
              )}
            </div>
          )}
        </div>
      )}
    </main>
  );
}
