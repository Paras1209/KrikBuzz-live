export const OVER_LEGAL_BALLS = 6;
export const WICKETS_PER_INNINGS = 10;
export const INNINGS_PER_MATCH = 2;

export const BUCKETS = ['0-5', '6-10', '11+'] as const;

export const POINTS_EXACT = 10;
export const POINTS_ADJACENT = 3;

export const CHAT_MAX_LEN = 280;
export const CHAT_RATE_LIMIT = {
  limit: 5,
  windowMs: 10_000,
} as const;

export const ASK_MAX_LEN = 300;
export const ASK_RATE_LIMIT = {
  limit: 10,
  windowMs: 60_000,
} as const;

export const AUTH_RATE_LIMIT = {
  limit: 10,
  windowMs: 60_000,
} as const;

export const FANOUT_DEADLINE_MS = 1000;
export const SIM_MAX_INTERVAL_MS = 3000;
export const SIM_MIN_INTERVAL_MS = 200;
export const SIM_DEFAULT_INTERVAL_MS = 2000;
export const SIM_DEFAULT_OVERS = 5;

export const BALLS_PAGE_DEFAULT = 1000;
export const BALLS_PAGE_MAX = 5000;

export const WS_PING_INTERVAL_MS = 20_000;
export const RING_BUFFER_SIZE = 200;
export const LEADERBOARD_SIZE = 50;

export const PASSWORD_MIN_LEN = 8;
export const PASSWORD_MAX_LEN = 72;
export const NAME_MIN_LEN = 1;
export const NAME_MAX_LEN = 50;

export const MAX_BODY_BYTES = 10 * 1024; // 10 KB

export const WS_MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB backpressure limit

export const COMMENTARY_TIMEOUT_MS = 4000;
export const MODERATION_TIMEOUT_MS = 2000;
export const ASK_TIMEOUT_MS = 8000;

export const DEMO_MATCH_ID = 'demo';

export const TEAM_A_NAME = 'Saffron XI';
export const TEAM_B_NAME = 'Indigo XI';

// Fictional lineups (A-16). Last 5 players bowl, rotated by over % 5.
export const TEAM_A_PLAYERS = [
  'Aarav Mehta',
  'Kavya Rao',
  'Rohan Nair',
  'Priya Deshmukh',
  'Vikram Shetty',
  'Neha Kulkarni',
  'Siddharth Iyer',
  'Ananya Verma',
  'Karan Malhotra',
  'Devika Joshi',
  'Arjun Pillai',
] as const;

export const TEAM_B_PLAYERS = [
  'Diya Kapoor',
  'Ishaan Chatterjee',
  'Meera Krishnan',
  'Kabir Bhatia',
  'Tanvi Menon',
  'Rahul Subramanian',
  'Zoya Siddiqui',
  'Nikhil Ghosh',
  'Aditi Saxena',
  'Varun Kulkarni',
  'Shreya Bansal',
] as const;

export const REFUSAL_MESSAGE =
  "I can only answer from this match's recorded data, and I can't answer that.";
