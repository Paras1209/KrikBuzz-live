import type {
  ApiErrorBody,
  Ball,
  Bucket,
  ChatMessage,
  ErrorCode,
  InningsSummary,
  LeaderboardEntry,
  MatchSummary,
  PredictionView,
  User,
} from '../shared/types';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly retryAfterSec?: number,
    public readonly details?: Array<{ path: string; issue: string }>
  ) {
    super(message);
  }
}

// Keep Bearer token strictly in JS memory rather than web storage.
let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(`/api${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    const retryHeader = res.headers.get('Retry-After');
    const retryAfterSec = retryHeader ? Number(retryHeader) : undefined;
    let body: ApiErrorBody | null = null;
    try {
      body = (await res.json()) as ApiErrorBody;
    } catch {
      // Non-JSON error fallback
    }
    throw new ApiClientError(
      res.status,
      body?.error?.code ?? 'INTERNAL',
      body?.error?.message ?? `Request failed (${res.status})`,
      Number.isFinite(retryAfterSec) ? retryAfterSec : undefined,
      body?.error?.details
    );
  }

  return (await res.json()) as T;
}

export const api = {
  signup(data: { email: string; password: string; name: string }) {
    return request<{ token: string; user: User }>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  login(data: { email: string; password: string }) {
    return request<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  me() {
    return request<{ user: User }>('/auth/me');
  },
  listMatches() {
    return request<{ matches: MatchSummary[] }>('/matches');
  },
  getMatch(matchId: string) {
    return request<{ match: MatchSummary; inningsSummaries: InningsSummary[] }>(
      `/matches/${encodeURIComponent(matchId)}`
    );
  },
  getBalls(matchId: string, since = 0, limit = 100) {
    return request<{ balls: Ball[]; hasMore: boolean }>(
      `/matches/${encodeURIComponent(matchId)}/balls?since=${since}&limit=${limit}`
    );
  },
  createPrediction(matchId: string, data: { innings: 1 | 2; over: number; bucket: Bucket }) {
    return request<{ prediction: PredictionView }>(
      `/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    );
  },
  getMyPredictions(matchId: string) {
    return request<{ predictions: PredictionView[] }>(
      `/matches/${encodeURIComponent(matchId)}/predictions/me`
    );
  },
  getLeaderboard(matchId: string) {
    return request<{ leaderboard: LeaderboardEntry[] }>(
      `/matches/${encodeURIComponent(matchId)}/leaderboard`
    );
  },
  getChat(matchId: string, limit = 50) {
    return request<{ messages: ChatMessage[] }>(
      `/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`
    );
  },
  postChat(matchId: string, text: string) {
    return request<{ message: ChatMessage }>(
      `/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      }
    );
  },
  ask(matchId: string, question: string) {
    return request<{ answer: string; refused: boolean }>(
      `/matches/${encodeURIComponent(matchId)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question }),
      }
    );
  },
};
