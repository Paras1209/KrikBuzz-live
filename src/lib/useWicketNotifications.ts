import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ball } from '../shared/types';

const PREF_KEY = 'krikbuzz-wicket-alerts';

export interface WicketAlertBanner {
  seq: number;
  title: string;
  body: string;
}

export function formatWicketNotification(ball: Ball): {
  title: string;
  body: string;
  tag: string;
} {
  const kind = ball.wicket?.kind.replace(/_/g, ' ') ?? 'out';
  const playerOut = ball.wicket?.playerOut ?? ball.batter;
  const score = `${ball.scoreboard.runs}/${ball.scoreboard.wickets} (${ball.scoreboard.overs} ov)`;
  return {
    title: `WICKET! ${playerOut} (${kind})`,
    body: `${ball.bowler} strikes at ${ball.ballLabel} · Score ${score}`,
    tag: `wicket-${ball.matchId}-${ball.cycle}-${ball.seq}`,
  };
}

function readPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

function readPref(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function useWicketNotifications() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(readPermission);
  const [prefEnabled, setPrefEnabled] = useState<boolean>(readPref);
  const [latestAlert, setLatestAlert] = useState<WicketAlertBanner | null>(null);
  const notifiedKeysRef = useRef<Set<string>>(new Set());
  const alertTimerRef = useRef<number | null>(null);
  const permissionRef = useRef(permission);
  const prefEnabledRef = useRef(prefEnabled);

  useEffect(() => {
    permissionRef.current = permission;
  }, [permission]);

  useEffect(() => {
    prefEnabledRef.current = prefEnabled;
  }, [prefEnabled]);

  useEffect(() => {
    return () => {
      if (alertTimerRef.current !== null) {
        window.clearTimeout(alertTimerRef.current);
      }
    };
  }, []);

  const enabled = permission === 'granted' && prefEnabled;

  const dismissAlert = useCallback(() => {
    if (alertTimerRef.current !== null) {
      window.clearTimeout(alertTimerRef.current);
      alertTimerRef.current = null;
    }
    setLatestAlert(null);
  }, []);

  const toggle = useCallback(async () => {
    const currentPerm = readPermission();
    setPermission(currentPerm);
    if (currentPerm === 'unsupported' || currentPerm === 'denied') {
      return;
    }

    if (currentPerm === 'granted') {
      const next = !prefEnabledRef.current;
      setPrefEnabled(next);
      try {
        localStorage.setItem(PREF_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return;
    }

    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      const next = result === 'granted';
      setPrefEnabled(next);
      try {
        localStorage.setItem(PREF_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
    } catch {
      // Permission request blocked by browser/iframe policy
    }
  }, []);

  const notifyIfWicket = useCallback((ball: Ball) => {
    if (!ball.wicket) return;
    const key = `${ball.matchId}:${ball.seq}`;
    if (notifiedKeysRef.current.has(key)) return;
    notifiedKeysRef.current.add(key);
    if (notifiedKeysRef.current.size > 100) {
      const oldest = notifiedKeysRef.current.values().next().value;
      if (oldest) notifiedKeysRef.current.delete(oldest);
    }

    const { title, body, tag } = formatWicketNotification(ball);

    // Always surface crisp in-app alert banner in real time
    setLatestAlert({ seq: ball.seq, title, body });
    if (alertTimerRef.current !== null) {
      window.clearTimeout(alertTimerRef.current);
    }
    alertTimerRef.current = window.setTimeout(() => {
      alertTimerRef.current = null;
      setLatestAlert(null);
    }, 7000);

    // Dispatch OS / push notification when opted in and permitted
    if (permissionRef.current !== 'granted' || !prefEnabledRef.current) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;

    const url = `/match/${encodeURIComponent(ball.matchId)}`;
    const options: NotificationOptions = {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      data: { url },
    };

    const showFallback = () => {
      try {
        const n = new Notification(title, options);
        n.onclick = () => {
          window.focus();
          n.close();
        };
      } catch {
        // Ignore notification errors in restricted contexts
      }
    };

    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      void navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, options))
        .catch(() => showFallback());
    } else {
      showFallback();
    }
  }, []);

  return {
    supported: permission !== 'unsupported',
    permission,
    enabled,
    latestAlert,
    dismissAlert,
    toggle,
    notifyIfWicket,
  };
}
