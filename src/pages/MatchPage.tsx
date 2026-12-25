import { useEffect, useRef, useState } from 'react';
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
import { useWicketNotifications } from '../lib/useWicketNotifications';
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
  const wicketAlerts = useWicketNotifications();
  const live = useMatchSocket(matchId, { onLiveBall: wicketAlerts.notifyIfWicket });
  const isDesktop = useIsDesktop();
  const [mobileTab, setMobileTab] = useState<MobileTab>('feed');
  const [sideTab, setSideTab] = useState<SideTab>('predict');
  const sideTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const mobileTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function handleTabKeyDown(
    e: React.KeyboardEvent,
    tabs: Array<{ id: string }>,
    current: string,
    select: (id: string) => void,
    refs: React.MutableRefObject<Record<string, HTMLButtonElement | null>>
  ) {
    const idx = tabs.findIndex((t) => t.id === current);
    if (idx === -1) return;
    let nextIdx = -1;
    if (e.key === 'ArrowRight') {
      nextIdx = (idx + 1) % tabs.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + tabs.length) % tabs.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = tabs.length - 1;
    }
    if (nextIdx !== -1) {
      e.preventDefault();
      const nextId = tabs[nextIdx].id;
      select(nextId);
      refs.current[nextId]?.focus();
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
          className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-slate-300 transition-colors hover:text-white"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          All matches
        </Link>
      </div>

      {live.loading ? (
        <LoadingState label="Connecting to live match..." />
      ) : live.error || !live.match ? (
        <div className="glass-card">
          <ErrorState message={live.error ?? 'Match not found.'} onRetry={() => void live.retry()} />
        </div>
      ) : (
        <div className="space-y-5">
          <Scoreboard
            match={live.match}
            scoreboard={live.scoreboard}
            status={live.status}
            recentBalls={live.balls}
            usingCachedData={live.usingCachedData}
            cachedAt={live.cachedAt}
            wicketAlert={wicketAlerts.latestAlert}
            onDismissWicketAlert={wicketAlerts.dismissAlert}
            alertsSupported={wicketAlerts.supported}
            alertsEnabled={wicketAlerts.enabled}
            alertsPermission={wicketAlerts.permission}
            onToggleAlerts={() => void wicketAlerts.toggle()}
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
                  className="skeuo-well grid grid-cols-4 gap-1.5 p-1.5"
                >
                  {SIDE_TABS.map((tab) => {
                    const active = sideTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        ref={(el) => {
                          sideTabRefs.current[tab.id] = el;
                        }}
                        id={`side-tab-${tab.id}`}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-controls={`side-panel-${tab.id}`}
                        tabIndex={active ? 0 : -1}
                        onClick={() => setSideTab(tab.id)}
                        onKeyDown={(e) =>
                          handleTabKeyDown(
                            e,
                            SIDE_TABS,
                            sideTab,
                            (id) => setSideTab(id as SideTab),
                            sideTabRefs
                          )
                        }
                        className={`min-h-[40px] px-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
                          active
                            ? 'skeuo-tab-active'
                            : 'rounded-[13px] text-slate-300 hover:text-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
                <div
                  role="tabpanel"
                  id={`side-panel-${sideTab}`}
                  aria-labelledby={`side-tab-${sideTab}`}
                  tabIndex={0}
                  className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                >
                  {renderSideContent(sideTab)}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div
                role="tablist"
                aria-label="Match sections"
                className="skeuo-well grid grid-cols-5 gap-1 p-1.5"
              >
                {MOBILE_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = mobileTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      ref={(el) => {
                        mobileTabRefs.current[tab.id] = el;
                      }}
                      id={`mobile-tab-${tab.id}`}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-controls={`mobile-panel-${tab.id}`}
                      tabIndex={active ? 0 : -1}
                      onClick={() => setMobileTab(tab.id)}
                      onKeyDown={(e) =>
                        handleTabKeyDown(
                          e,
                          MOBILE_TABS,
                          mobileTab,
                          (id) => setMobileTab(id as MobileTab),
                          mobileTabRefs
                        )
                      }
                      className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
                        active ? 'skeuo-tab-active' : 'rounded-[13px] text-slate-300 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div
                role="tabpanel"
                id={`mobile-panel-${mobileTab}`}
                aria-labelledby={`mobile-tab-${mobileTab}`}
                tabIndex={0}
                className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
              >
                {mobileTab === 'feed' ? (
                  <BallFeed balls={live.balls} inningsSummaries={live.inningsSummaries} />
                ) : (
                  renderSideContent(mobileTab)
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
