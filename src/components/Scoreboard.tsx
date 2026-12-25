import { useEffect, useRef } from 'react';
import { Bell, BellOff, Wifi, WifiOff, X } from 'lucide-react';
import type { Ball, MatchSummary, Scoreboard as ScoreboardData } from '../shared/types';
import type { ConnectionStatus } from '../lib/useMatchSocket';
import type { WicketAlertBanner } from '../lib/useWicketNotifications';

function ballChipText(ball: Ball): string {
  if (ball.wicket) return 'W';
  if (ball.extras.type === 'wide') return 'Wd';
  if (ball.extras.type === 'no_ball') return ball.runsBat > 0 ? `${ball.runsBat}+Nb` : 'Nb';
  if (ball.extras.type === 'bye') return `${ball.extras.runs}B`;
  if (ball.extras.type === 'leg_bye') return `${ball.extras.runs}Lb`;
  return String(ball.runsBat);
}

function ballChipTone(ball: Ball): string {
  if (ball.wicket) return 'chip-wicket bg-gradient-to-b from-rose-500 via-red-600 to-red-800 text-white';
  if (ball.runsBat === 6) return 'chip-six bg-gradient-to-b from-amber-300 via-amber-500 to-amber-600 text-slate-950 font-bold';
  if (ball.runsBat === 4) return 'chip-four bg-gradient-to-b from-emerald-300 via-emerald-500 to-emerald-700 text-slate-950 font-bold';
  if (!ball.legal) return 'chip-extra bg-gradient-to-b from-slate-500/70 to-slate-800/90 text-amber-200';
  if (ball.totalRuns === 0) return 'chip-dot bg-gradient-to-b from-white/12 to-slate-900/70 text-slate-300';
  return 'chip-run bg-gradient-to-b from-slate-500/65 to-slate-800/95 text-white';
}

export function Scoreboard({
  match,
  scoreboard,
  status,
  recentBalls,
  usingCachedData = false,
  cachedAt = null,
  wicketAlert = null,
  onDismissWicketAlert,
  alertsSupported = false,
  alertsEnabled = false,
  alertsPermission = 'default',
  onToggleAlerts,
}: {
  match: MatchSummary;
  scoreboard: ScoreboardData | null;
  status: ConnectionStatus;
  recentBalls: Ball[];
  usingCachedData?: boolean;
  cachedAt?: string | null;
  wicketAlert?: WicketAlertBanner | null;
  onDismissWicketAlert?: () => void;
  alertsSupported?: boolean;
  alertsEnabled?: boolean;
  alertsPermission?: NotificationPermission | 'unsupported';
  onToggleAlerts?: () => void;
}) {
  const battingTeam = !scoreboard || scoreboard.innings === 1 ? match.teamA : match.teamB;
  const bowlingTeam = !scoreboard || scoreboard.innings === 1 ? match.teamB : match.teamA;

  const latestBall = recentBalls.length > 0 ? recentBalls[recentBalls.length - 1] : null;
  const currentOverBalls = latestBall
    ? recentBalls.filter(
        (b) =>
          b.cycle === latestBall.cycle &&
          b.innings === latestBall.innings &&
          b.over === latestBall.over
      )
    : [];

  const overStripRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = overStripRef.current;
    if (el) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [latestBall?.seq]);

  const runsNeeded =
    scoreboard && scoreboard.innings === 2 && scoreboard.target !== null
      ? Math.max(0, scoreboard.target - scoreboard.runs)
      : null;

  const statusMeta: Record<ConnectionStatus, { label: string; dot: string; text: string }> = {
    live: { label: 'Live', dot: 'bg-emerald-400', text: 'text-emerald-300' },
    connecting: { label: 'Connecting', dot: 'bg-amber-400', text: 'text-amber-300' },
    reconnecting: { label: 'Reconnecting', dot: 'bg-amber-400', text: 'text-amber-300' },
    offline: { label: 'Offline', dot: 'bg-red-400', text: 'text-red-300' },
  };
  const conn = statusMeta[status];

  return (
    <section
      aria-label="Live scoreboard"
      className="skeuo-console px-5 py-5 text-white sm:px-7 sm:py-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-300/90">
            <span className="truncate">{match.title}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Innings {scoreboard?.innings ?? 1} of 2</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">Cycle {match.cycle}</span>
          </div>
          <h1 className="mt-1.5 font-[family-name:var(--font-display)] text-2xl font-bold tracking-normal text-white sm:text-3xl">
            {battingTeam}{' '}
            <span className="font-normal text-slate-400">vs {bowlingTeam}</span>
          </h1>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {alertsSupported && onToggleAlerts ? (
            <button
              type="button"
              onClick={onToggleAlerts}
              disabled={alertsPermission === 'denied'}
              aria-pressed={alertsEnabled}
              aria-label={
                alertsPermission === 'denied'
                  ? 'Wicket notifications blocked in browser settings'
                  : alertsEnabled
                  ? 'Disable wicket notifications'
                  : 'Enable wicket notifications'
              }
              title={
                alertsPermission === 'denied'
                  ? 'Notifications blocked in browser settings'
                  : alertsEnabled
                  ? 'Wicket alerts on'
                  : 'Notify me on wickets'
              }
              className={`skeuo-btn-secondary inline-flex h-8 items-center gap-1.5 px-2.5 text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:opacity-50 ${
                alertsEnabled ? 'text-emerald-300' : 'text-slate-300'
              }`}
            >
              {alertsEnabled ? (
                <Bell className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <BellOff className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {alertsPermission === 'denied'
                  ? 'Blocked'
                  : alertsEnabled
                  ? 'Alerts on'
                  : 'Wicket alerts'}
              </span>
            </button>
          ) : null}

          {/* Real WebSocket connection state indicator */}
          <div
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-xs font-semibold"
            role="status"
            aria-live="polite"
          >
            {status === 'offline' ? (
              <WifiOff className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
            ) : (
              <span
                className={`h-2.5 w-2.5 rounded-full shadow-[0_0_8px_currentColor] ${conn.dot} ${conn.text}`}
                aria-hidden="true"
              />
            )}
            <span className={conn.text}>
              {usingCachedData && cachedAt
                ? `Saved ${new Date(cachedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                : conn.label}
            </span>
            {status === 'live' ? (
              <Wifi className="sr-only" aria-hidden="true" />
            ) : null}
          </div>
        </div>
      </div>

      {wicketAlert ? (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-rose-400/50 bg-rose-950/75 px-4 py-2.5 text-rose-100 shadow-lg backdrop-blur-sm"
        >
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-wide text-rose-200">{wicketAlert.title}</p>
            <p className="truncate text-xs text-rose-100/90">{wicketAlert.body}</p>
          </div>
          {onDismissWicketAlert ? (
            <button
              type="button"
              onClick={onDismissWicketAlert}
              aria-label="Dismiss wicket alert"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-300/30 text-rose-100 transition-colors hover:bg-rose-900/60"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Recessed skeuomorphic scoreboard readout trough */}
      <div
        className="skeuo-readout mt-5 flex flex-wrap items-end justify-between gap-5 px-4 py-4 sm:px-5"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="flex items-baseline gap-4">
          <div className="font-[family-name:var(--font-mono)] text-4xl font-bold leading-none tracking-tight text-white tabular-nums sm:text-5xl">
            {scoreboard ? `${scoreboard.runs}/${scoreboard.wickets}` : '0/0'}
          </div>
          <div className="font-[family-name:var(--font-mono)] text-sm font-medium text-slate-300 tabular-nums sm:text-base">
            ({scoreboard ? scoreboard.overs : '0.0'} / {match.oversPerInnings}.0 ov)
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          <div>
            <p className="text-xs text-slate-400">Run rate</p>
            <p className="font-[family-name:var(--font-mono)] text-base font-semibold text-white tabular-nums">
              {scoreboard ? scoreboard.runRate.toFixed(2) : '0.00'}
            </p>
          </div>
          {scoreboard?.innings === 2 && scoreboard.target !== null ? (
            <div>
              <p className="text-xs text-slate-400">Target</p>
              <p className="font-[family-name:var(--font-mono)] text-base font-semibold text-amber-300 tabular-nums">
                {scoreboard.target}
                {runsNeeded !== null ? (
                  <span className="ml-1.5 font-[family-name:var(--font-sans)] text-xs font-normal text-slate-300">
                    (need {runsNeeded})
                  </span>
                ) : null}
              </p>
            </div>
          ) : null}
          {latestBall ? (
            <div>
              <p className="text-xs text-slate-400">On strike</p>
              <p className="text-sm font-medium text-slate-200 whitespace-nowrap">
                {latestBall.batter}
                <span className="ml-1.5 text-xs font-normal text-slate-400">
                  vs {latestBall.bowler}
                </span>
              </p>
            </div>
          ) : null}
        </div>
      </div>

      {/* This over timeline strip */}
      <div className="mt-4 flex items-center gap-2.5 border-t border-white/10 pt-4">
        <span className="mr-1 shrink-0 whitespace-nowrap text-xs font-medium text-slate-300 tabular-nums">
          Over {latestBall ? latestBall.over + 1 : 1}
        </span>
        {currentOverBalls.length === 0 ? (
          <span className="text-xs text-slate-400">Waiting for first delivery</span>
        ) : (
          <div
            ref={overStripRef}
            aria-label="Current over deliveries"
            className="flex min-w-0 flex-1 flex-nowrap items-center gap-2 overflow-x-auto py-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          >
            {currentOverBalls.map((b) => (
              <span
                key={b.seq}
                title={`Ball ${b.ballLabel}: ${b.totalRuns} run${b.totalRuns === 1 ? '' : 's'}`}
                className={`skeuo-chip inline-flex h-8 min-w-[34px] shrink-0 items-center justify-center px-2 font-[family-name:var(--font-mono)] text-xs font-semibold whitespace-nowrap tabular-nums ${ballChipTone(b)}`}
              >
                {ballChipText(b)}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
