import { MATCH_CONFIG } from './matchConfig';

export { MATCH_CONFIG };

// Re-exported from MATCH_CONFIG so all modules share one source of truth.
export const OVER_LEGAL_BALLS: number = MATCH_CONFIG.ballsPerOver;
export const WICKETS_PER_INNINGS: number = MATCH_CONFIG.wicketsPerInnings;
export const INNINGS_PER_MATCH: number = MATCH_CONFIG.inningsPerMatch;
export const MAX_OVERS_PER_INNINGS: number = MATCH_CONFIG.maxOversPerInnings;

export const BUCKETS = MATCH_CONFIG.predictionBuckets;

export const POINTS_EXACT: number = MATCH_CONFIG.pointsExact;
export const POINTS_ADJACENT: number = MATCH_CONFIG.pointsAdjacent;

export const CHAT_MAX_LEN: number = MATCH_CONFIG.chatMaxLen;
export const CHAT_RATE_LIMIT = MATCH_CONFIG.chatRateLimit;

export const ASK_MAX_LEN: number = MATCH_CONFIG.askMaxLen;
export const ASK_RATE_LIMIT = MATCH_CONFIG.askRateLimit;

export const AUTH_RATE_LIMIT = MATCH_CONFIG.authRateLimit;

export const FANOUT_DEADLINE_MS = 1000;
export const SIM_ENABLED_DEFAULT: boolean = MATCH_CONFIG.simEnabled;
export const SIM_MAX_INTERVAL_MS: number = MATCH_CONFIG.maxBallIntervalMs;
export const SIM_MIN_INTERVAL_MS: number = MATCH_CONFIG.minBallIntervalMs;
export const SIM_DEFAULT_INTERVAL_MS: number = MATCH_CONFIG.ballIntervalMs;
export const SIM_DEFAULT_OVERS: number = MATCH_CONFIG.oversPerInnings;
export const SIM_WARM_START_BALLS: number = MATCH_CONFIG.warmStartBalls;
export const BOWLERS_PER_TEAM: number = MATCH_CONFIG.bowlersPerTeam;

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

export const COMMENTARY_TIMEOUT_MS = 12000;
export const SUMMARY_TIMEOUT_MS = 10000;
export const MODERATION_TIMEOUT_MS = 4000;
export const ASK_TIMEOUT_MS = 8000;

export const DEMO_MATCH_ID: string = MATCH_CONFIG.demoMatchId;

export const TEAM_A_NAME: string = MATCH_CONFIG.teamAName;
export const TEAM_B_NAME: string = MATCH_CONFIG.teamBName;

export const TEAM_A_PLAYERS = MATCH_CONFIG.teamAPlayers;
export const TEAM_B_PLAYERS = MATCH_CONFIG.teamBPlayers;

export const REFUSAL_MESSAGE =
  "I can only answer from this match's recorded data, and I can't answer that.";
