export type Role = 'fan' | 'admin';
export type Bucket = '0-5' | '6-10' | '11+';
export type ExtraType = 'wide' | 'no_ball' | 'bye' | 'leg_bye';
export type WicketKind = 'bowled' | 'caught' | 'lbw' | 'run_out' | 'stumped';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}

export interface Scoreboard {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  inningsComplete: boolean;
  matchComplete: boolean;
}

export interface PredictionTarget {
  innings: 1 | 2;
  over: number; // 0-based (A-01)
}

export interface Delivery {
  batter: string;
  bowler: string;
  runsBat: number;
  extras: {
    type: ExtraType | null;
    runs: number;
  };
  wicket: {
    kind: WicketKind;
    playerOut: string;
  } | null;
}

export interface InningsState {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  target: number | null;
  oversPerInnings: number;
  inningsComplete: boolean;
  matchComplete: boolean;
}

export interface LastBallState {
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  inningsComplete: boolean;
  matchComplete: boolean;
}

export interface Ball {
  type: 'ball';
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number; // 0-based
  ballInOver: number; // 0..6 legal balls completed in this over after delivery
  ballLabel: string; // e.g. "3.4"
  legal: boolean;
  batter: string;
  bowler: string;
  runsBat: number;
  extras: { type: ExtraType | null; runs: number };
  wicket: { kind: WicketKind; playerOut: string } | null;
  totalRuns: number;
  scoreboard: Scoreboard;
  predictionTarget: PredictionTarget;
  commentary: string | null;
  commentarySource: 'llm' | 'template' | null;
  ts: number; // epoch ms when published
}

export interface MatchSummary {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  status: 'live';
  lastSeq: number;
  cycle: number;
  oversPerInnings: number;
  scoreboard: Scoreboard | null;
  predictionTarget: PredictionTarget;
}

export interface InningsSummary {
  id: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  highlights: [string, string, string];
  source: 'llm' | 'template';
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
  exact: number;
}

export interface PredictionView {
  id: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: Bucket;
  status: 'pending' | 'scored';
  points: number | null;
  actualRuns: number | null;
  actualBucket: Bucket | null;
  createdAt: string;
}

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'INVALID_CREDENTIALS'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'EMAIL_TAKEN'
  | 'PREDICTION_EXISTS'
  | 'PREDICTION_LOCKED'
  | 'PREDICTION_NOT_OPEN'
  | 'PAYLOAD_TOO_LARGE'
  | 'MESSAGE_BLOCKED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    details?: Array<{ path: string; issue: string }>;
  };
}

export type WsServerMessage =
  | { type: 'hello'; matchId: string; serverTime: number; lastSeq: number }
  | Ball
  | { type: 'commentary'; matchId: string; seq: number; text: string; source: 'llm' | 'template' }
  | { type: 'chat'; message: ChatMessage }
  | {
      type: 'over_scored';
      matchId: string;
      cycle: number;
      innings: 1 | 2;
      over: number;
      runs: number;
      bucket: Bucket;
    }
  | { type: 'leaderboard'; matchId: string; leaderboard: LeaderboardEntry[] }
  | { type: 'innings_summary'; summary: InningsSummary };

export interface SimState {
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  target: number | null;
  oversPerInnings: number;
  strikerIdx: number;
  nonStrikerIdx: number;
  nextBatterIdx: number;
  battingTeam: string[];
  bowlingTeam: string[];
}

export type AskIntent =
  | 'CURRENT_SCORE'
  | 'RUN_RATE'
  | 'TOP_SCORER'
  | 'TOP_WICKET_TAKER'
  | 'PLAYER_STATS'
  | 'BOUNDARIES'
  | 'EXTRAS'
  | 'LAST_WICKET'
  | 'OVER_RUNS'
  | 'LEADERBOARD_TOP'
  | 'UNSUPPORTED';
