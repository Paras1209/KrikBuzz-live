import { useCallback, useEffect, useReducer, useRef } from 'react';
import type {
  Ball,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchSummary,
  PredictionTarget,
  Scoreboard,
  WsServerMessage,
} from '../shared/types';
import { api } from './api';

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface MatchLiveState {
  status: ConnectionStatus;
  loading: boolean;
  error: string | null;
  match: MatchSummary | null;
  balls: Ball[]; // oldest -> newest sorted by seq
  lastSeq: number;
  scoreboard: Scoreboard | null;
  predictionTarget: PredictionTarget;
  leaderboard: LeaderboardEntry[];
  chatMessages: ChatMessage[];
  inningsSummaries: InningsSummary[];
  lastOverScoredAt: number;
}

type Action =
  | { type: 'LOAD_START' }
  | { type: 'LOAD_ERROR'; message: string }
  | {
      type: 'INIT';
      match: MatchSummary;
      balls: Ball[];
      leaderboard: LeaderboardEntry[];
      chatMessages: ChatMessage[];
      inningsSummaries: InningsSummary[];
    }
  | { type: 'STATUS'; status: ConnectionStatus }
  | { type: 'BALL'; ball: Ball }
  | { type: 'BACKFILL'; balls: Ball[] }
  | { type: 'COMMENTARY'; seq: number; text: string; source: 'llm' | 'template' }
  | { type: 'CHAT'; message: ChatMessage }
  | { type: 'LEADERBOARD'; leaderboard: LeaderboardEntry[] }
  | { type: 'OVER_SCORED' }
  | { type: 'INNINGS_SUMMARY'; summary: InningsSummary };

function mergeBalls(existing: Ball[], incoming: Ball[]): Ball[] {
  const map = new Map<number, Ball>();
  for (const b of existing) map.set(b.seq, b);
  for (const b of incoming) {
    const prev = map.get(b.seq);
    if (prev && prev.commentary && !b.commentary) {
      map.set(b.seq, { ...b, commentary: prev.commentary, commentarySource: prev.commentarySource });
    } else {
      map.set(b.seq, b);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => a.seq - b.seq)
    .slice(-180);
}

function reducer(state: MatchLiveState, action: Action): MatchLiveState {
  switch (action.type) {
    case 'LOAD_START':
      return { ...state, loading: true, error: null };
    case 'LOAD_ERROR':
      return { ...state, loading: false, error: action.message };
    case 'INIT': {
      const merged = mergeBalls([], action.balls);
      const latest = merged.length > 0 ? merged[merged.length - 1] : null;
      const syncedLastSeq = latest ? Math.max(latest.seq, action.match.lastSeq) : action.match.lastSeq;
      const syncedScoreboard = latest ? latest.scoreboard : action.match.scoreboard;
      const syncedTarget = latest ? latest.predictionTarget : action.match.predictionTarget;
      return {
        ...state,
        loading: false,
        error: null,
        match: {
          ...action.match,
          cycle: latest ? latest.cycle : action.match.cycle,
          lastSeq: syncedLastSeq,
          scoreboard: syncedScoreboard,
          predictionTarget: syncedTarget,
        },
        balls: merged,
        lastSeq: syncedLastSeq,
        scoreboard: syncedScoreboard,
        predictionTarget: syncedTarget,
        leaderboard: action.leaderboard,
        chatMessages: action.chatMessages,
        inningsSummaries: action.inningsSummaries,
      };
    }
    case 'STATUS':
      return { ...state, status: action.status };
    case 'BALL': {
      if (state.balls.some((b) => b.seq === action.ball.seq)) {
        return state;
      }
      const nextBalls = mergeBalls(state.balls, [action.ball]);
      const latest = nextBalls[nextBalls.length - 1];
      if (!latest || latest.seq < state.lastSeq) {
        return { ...state, balls: nextBalls };
      }
      return {
        ...state,
        balls: nextBalls,
        lastSeq: latest.seq,
        scoreboard: latest.scoreboard,
        predictionTarget: latest.predictionTarget,
        match: state.match
          ? {
              ...state.match,
              cycle: latest.cycle,
              lastSeq: latest.seq,
              scoreboard: latest.scoreboard,
              predictionTarget: latest.predictionTarget,
            }
          : state.match,
      };
    }
    case 'BACKFILL': {
      const nextBalls = mergeBalls(state.balls, action.balls);
      const latest = nextBalls.length > 0 ? nextBalls[nextBalls.length - 1] : null;
      if (!latest || latest.seq < state.lastSeq) {
        return { ...state, balls: nextBalls };
      }
      return {
        ...state,
        balls: nextBalls,
        lastSeq: latest.seq,
        scoreboard: latest.scoreboard,
        predictionTarget: latest.predictionTarget,
      };
    }
    case 'COMMENTARY': {
      const nextBalls = state.balls.map((b) =>
        b.seq === action.seq
          ? { ...b, commentary: action.text, commentarySource: action.source }
          : b
      );
      return { ...state, balls: nextBalls };
    }
    case 'CHAT': {
      if (state.chatMessages.some((m) => m.id === action.message.id)) {
        return state;
      }
      return {
        ...state,
        chatMessages: [...state.chatMessages, action.message].slice(-100),
      };
    }
    case 'LEADERBOARD':
      return { ...state, leaderboard: action.leaderboard };
    case 'OVER_SCORED':
      return { ...state, lastOverScoredAt: Date.now() };
    case 'INNINGS_SUMMARY': {
      if (
        state.inningsSummaries.some(
          (s) => s.cycle === action.summary.cycle && s.innings === action.summary.innings
        )
      ) {
        return state;
      }
      // Keep only current cycle summaries alongside latest
      const filtered = state.inningsSummaries.filter((s) => s.cycle === action.summary.cycle);
      return {
        ...state,
        inningsSummaries: [...filtered, action.summary].sort((a, b) => a.innings - b.innings),
      };
    }
    default:
      return state;
  }
}

const initialState: MatchLiveState = {
  status: 'connecting',
  loading: true,
  error: null,
  match: null,
  balls: [],
  lastSeq: 0,
  scoreboard: null,
  predictionTarget: { innings: 1, over: 0 },
  leaderboard: [],
  chatMessages: [],
  inningsSummaries: [],
  lastOverScoredAt: 0,
};

const RECONNECT_STATUS_BUFFER_MS = 3500;

export function useMatchSocket(matchId: string) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const lastSeqRef = useRef<number>(0);
  const statusRef = useRef<ConnectionStatus>('connecting');
  const retryCountRef = useRef<number>(0);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const statusBufferTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef<boolean>(false);
  const loadIdRef = useRef<number>(0);

  const clearStatusBuffer = useCallback(() => {
    if (statusBufferTimerRef.current !== null) {
      window.clearTimeout(statusBufferTimerRef.current);
      statusBufferTimerRef.current = null;
    }
  }, []);

  const setStatus = useCallback(
    (next: ConnectionStatus) => {
      if (statusRef.current === next) return;
      statusRef.current = next;
      dispatch({ type: 'STATUS', status: next });
    },
    []
  );

  useEffect(() => {
    lastSeqRef.current = state.lastSeq;
  }, [state.lastSeq]);

  const backfillGap = useCallback(
    async (since: number) => {
      try {
        const res = await api.getBalls(matchId, since, 200);
        if (!unmountedRef.current && res.balls.length > 0) {
          dispatch({ type: 'BACKFILL', balls: res.balls });
        }
      } catch {
        // Retry naturally on next reconnect
      }
    },
    [matchId]
  );

  const connect = useCallback(
    (since: number) => {
      if (unmountedRef.current) return;

      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      if (socketRef.current) {
        const prev = socketRef.current;
        prev.onopen = null;
        prev.onmessage = null;
        prev.onclose = null;
        prev.onerror = null;
        prev.close();
        socketRef.current = null;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      const ws = new WebSocket(wsUrl);
      socketRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current || socketRef.current !== ws) return;
        retryCountRef.current = 0;
        clearStatusBuffer();
        setStatus('live');
      };

      ws.onmessage = (event) => {
        if (unmountedRef.current || socketRef.current !== ws) return;
        let msg: WsServerMessage;
        try {
          msg = JSON.parse(event.data as string) as WsServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'ball') {
          if (lastSeqRef.current > 0 && msg.seq > lastSeqRef.current + 1) {
            void backfillGap(lastSeqRef.current);
          }
          if (msg.seq > lastSeqRef.current) {
            lastSeqRef.current = msg.seq;
          }
          dispatch({ type: 'BALL', ball: msg });
        } else if (msg.type === 'commentary') {
          dispatch({
            type: 'COMMENTARY',
            seq: msg.seq,
            text: msg.text,
            source: msg.source,
          });
        } else if (msg.type === 'chat') {
          dispatch({ type: 'CHAT', message: msg.message });
        } else if (msg.type === 'leaderboard') {
          dispatch({ type: 'LEADERBOARD', leaderboard: msg.leaderboard });
        } else if (msg.type === 'over_scored') {
          dispatch({ type: 'OVER_SCORED' });
        } else if (msg.type === 'innings_summary') {
          dispatch({ type: 'INNINGS_SUMMARY', summary: msg.summary });
        }
      };

      ws.onclose = () => {
        if (unmountedRef.current || socketRef.current !== ws) return;
        socketRef.current = null;

        if (!navigator.onLine) {
          clearStatusBuffer();
          setStatus('offline');
        } else if (statusRef.current === 'live') {
          // Hold "Live" briefly so transient drops that reconnect quickly do not flicker.
          if (statusBufferTimerRef.current === null) {
            statusBufferTimerRef.current = window.setTimeout(() => {
              statusBufferTimerRef.current = null;
              if (!unmountedRef.current && socketRef.current?.readyState !== WebSocket.OPEN) {
                setStatus(navigator.onLine ? 'reconnecting' : 'offline');
              }
            }, RECONNECT_STATUS_BUFFER_MS);
          }
        } else {
          setStatus('reconnecting');
        }

        // Exponential backoff 500ms -> 10s cap with full jitter
        const base = Math.min(10_000, 500 * Math.pow(2, retryCountRef.current));
        const delay = Math.round(Math.random() * base) + 250;
        retryCountRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          connect(lastSeqRef.current);
        }, delay);
      };

      ws.onerror = () => {
        if (socketRef.current !== ws) return;
        ws.close();
      };
    },
    [backfillGap, clearStatusBuffer, matchId, setStatus]
  );

  const loadInitial = useCallback(async () => {
    const requestId = ++loadIdRef.current;
    clearStatusBuffer();
    dispatch({ type: 'LOAD_START' });
    setStatus('connecting');
    try {
      const [matchRes, boardRes, chatRes] = await Promise.all([
        api.getMatch(matchId),
        api.getLeaderboard(matchId),
        api.getChat(matchId, 50),
      ]);
      if (unmountedRef.current || requestId !== loadIdRef.current) return;

      // Always fetch relative to current lastSeq so refreshes start at the live edge
      // instead of replaying from ball #200.
      const initialSince = Math.max(0, matchRes.match.lastSeq - 120);
      const ballsRes = await api.getBalls(matchId, initialSince, 200);
      if (unmountedRef.current || requestId !== loadIdRef.current) return;

      // Take the latest 120 balls for crisp initial render
      const recentBalls = ballsRes.balls.slice(-120);
      const startSeq =
        recentBalls.length > 0 ? recentBalls[recentBalls.length - 1].seq : matchRes.match.lastSeq;
      lastSeqRef.current = startSeq;

      dispatch({
        type: 'INIT',
        match: matchRes.match,
        balls: recentBalls,
        leaderboard: boardRes.leaderboard,
        chatMessages: chatRes.messages,
        inningsSummaries: matchRes.inningsSummaries,
      });

      connect(startSeq);
    } catch (err) {
      if (unmountedRef.current || requestId !== loadIdRef.current) return;
      dispatch({
        type: 'LOAD_ERROR',
        message: err instanceof Error ? err.message : 'Unable to load match data.',
      });
      setStatus('offline');
    }
  }, [clearStatusBuffer, connect, matchId, setStatus]);

  useEffect(() => {
    unmountedRef.current = false;
    void loadInitial();

    const onOnline = () => {
      if (statusRef.current !== 'live') {
        setStatus('reconnecting');
      }
      connect(lastSeqRef.current);
    };
    const onOffline = () => {
      clearStatusBuffer();
      setStatus('offline');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      unmountedRef.current = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearStatusBuffer();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (socketRef.current) {
        const prev = socketRef.current;
        prev.onopen = null;
        prev.onmessage = null;
        prev.onclose = null;
        prev.onerror = null;
        prev.close();
        socketRef.current = null;
      }
    };
  }, [clearStatusBuffer, connect, loadInitial, setStatus]);

  return {
    ...state,
    retry: loadInitial,
  };
}
