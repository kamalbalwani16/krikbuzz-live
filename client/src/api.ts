import type {
  Ball,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchScorecard,
  Prediction,
  PredictionBucket,
  User,
} from './types';

const TOKEN_KEY = 'krikbuzz_token';
const SCORECARD_CACHE_PREFIX = 'krikbuzz_scorecard_';

export class ApiError extends Error {
  status: number;
  flagged?: boolean;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    extra?: { flagged?: boolean; retryAfterSeconds?: number }
  ) {
    super(message);
    this.status = status;
    this.flagged = extra?.flagged;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function saveCachedScorecard(matchId: string, scorecard: MatchScorecard): void {
  try {
    localStorage.setItem(SCORECARD_CACHE_PREFIX + matchId, JSON.stringify(scorecard));
  } catch {
    // ignore quota errors
  }
}

export function loadCachedScorecard(matchId: string): MatchScorecard | null {
  try {
    const raw = localStorage.getItem(SCORECARD_CACHE_PREFIX + matchId);
    return raw ? (JSON.parse(raw) as MatchScorecard) : null;
  } catch {
    return null;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, {
      flagged: data?.flagged,
      retryAfterSeconds: data?.retryAfterSeconds,
    });
  }
  return data as T;
}

export const api = {
  signup(email: string, password: string, name: string) {
    return request<{ token: string; user: User }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    });
  },
  login(email: string, password: string) {
    return request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  me() {
    return request<{ user: User }>('/api/auth/me');
  },
  listMatches() {
    return request<{ matches: MatchScorecard[] }>('/api/matches');
  },
  getMatch(id: string) {
    return request<{
      match: MatchScorecard;
      viewers: number;
      summaries: InningsSummary[];
      recentBalls: Ball[];
    }>(`/api/matches/${encodeURIComponent(id)}`);
  },
  getBallsSince(id: string, since: number) {
    return request<{ balls: Ball[]; lastSeq: number }>(
      `/api/matches/${encodeURIComponent(id)}/balls?since=${since}`
    );
  },
  getLeaderboard(id: string) {
    return request<{ leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(id)}/leaderboard`
    );
  },
  getMyPredictions(id: string) {
    return request<{ predictions: Prediction[] }>(
      `/api/matches/${encodeURIComponent(id)}/predictions/me`
    );
  },
  submitPrediction(id: string, innings: number, over: number, bucket: PredictionBucket) {
    return request<{ prediction: Prediction }>(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: JSON.stringify({ innings, over, bucket }),
    });
  },
  getChat(id: string) {
    return request<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat`);
  },
  sendChat(id: string, text: string) {
    return request<{ message: ChatMessage }>(`/api/matches/${encodeURIComponent(id)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },
  askMatch(id: string, question: string) {
    return request<{ answer: string; source: string; refused: boolean }>(
      `/api/matches/${encodeURIComponent(id)}/ask`,
      {
        method: 'POST',
        body: JSON.stringify({ question }),
      }
    );
  },
  simulate(
    id: string,
    override?: {
      count?: number;
      runs?: number;
      extraType?: 'none' | 'wide' | 'noball' | 'bye' | 'legbye';
      isWicket?: boolean;
      wicketType?: 'bowled' | 'caught' | 'lbw' | 'runout' | 'stumped';
    }
  ) {
    return request<{ ball: Ball; scorecard: MatchScorecard }>(
      `/api/matches/${encodeURIComponent(id)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(override || {}),
      }
    );
  },
  setSimulatorPaused(paused: boolean) {
    return request<{ paused: boolean }>('/api/admin/simulator', {
      method: 'POST',
      body: JSON.stringify({ paused }),
    });
  },
};
