import type {
  Ball,
  InningsSummary,
  LeaderboardEntry,
  MatchSummary,
  PredictionTarget,
  Scoreboard,
} from '../shared/types';

export interface CachedScorecardSnapshot {
  matchId: string;
  match: MatchSummary;
  scoreboard: Scoreboard | null;
  predictionTarget: PredictionTarget;
  balls: Ball[];
  inningsSummaries: InningsSummary[];
  leaderboard: LeaderboardEntry[];
  lastSeq: number;
  savedAt: string;
}

const MATCHES_CACHE_KEY = 'krikbuzz-matches-v1';
const SCORECARD_KEY_PREFIX = 'krikbuzz-scorecard-v1:';
const MAX_CACHED_BALLS = 60;

export function saveCachedMatches(matches: MatchSummary[]): void {
  try {
    if (typeof window === 'undefined') return;
    localStorage.setItem(
      MATCHES_CACHE_KEY,
      JSON.stringify({ matches, savedAt: new Date().toISOString() })
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadCachedMatches(): { matches: MatchSummary[]; savedAt: string } | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = localStorage.getItem(MATCHES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { matches?: unknown; savedAt?: unknown };
    if (!Array.isArray(parsed.matches) || typeof parsed.savedAt !== 'string') return null;
    return { matches: parsed.matches as MatchSummary[], savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function saveScorecardSnapshot(snapshot: Omit<CachedScorecardSnapshot, 'savedAt'>): void {
  try {
    if (typeof window === 'undefined') return;
    const trimmed: CachedScorecardSnapshot = {
      ...snapshot,
      balls: snapshot.balls.slice(-MAX_CACHED_BALLS),
      leaderboard: snapshot.leaderboard.slice(0, 20),
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${SCORECARD_KEY_PREFIX}${snapshot.matchId}`, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadScorecardSnapshot(matchId: string): CachedScorecardSnapshot | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = localStorage.getItem(`${SCORECARD_KEY_PREFIX}${matchId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedScorecardSnapshot>;
    if (!parsed.match || !Array.isArray(parsed.balls) || typeof parsed.savedAt !== 'string') {
      return null;
    }
    return {
      matchId,
      match: parsed.match,
      scoreboard: parsed.scoreboard ?? parsed.match.scoreboard ?? null,
      predictionTarget: parsed.predictionTarget ?? parsed.match.predictionTarget,
      balls: parsed.balls,
      inningsSummaries: Array.isArray(parsed.inningsSummaries) ? parsed.inningsSummaries : [],
      leaderboard: Array.isArray(parsed.leaderboard) ? parsed.leaderboard : [],
      lastSeq: typeof parsed.lastSeq === 'number' ? parsed.lastSeq : parsed.match.lastSeq,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}
