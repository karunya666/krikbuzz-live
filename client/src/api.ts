import type {
  AskResponse,
  AuthResponse,
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchState,
  PredictionBucket,
  PredictionRecord,
  UserPublic,
} from './types.ts';

const API_BASE = ((import.meta.env.VITE_API_URL as string) || '').replace(/\/$/, '');

export function getWsBaseUrl(): string {
  if (import.meta.env.VITE_WS_URL) {
    return (import.meta.env.VITE_WS_URL as string).replace(/\/$/, '');
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

export function getApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

const TOKEN_KEY = 'krikbuzz_token';
const USER_KEY = 'krikbuzz_user';
const CACHE_PREFIX = 'krikbuzz_offline_';

export interface StoredAuth {
  token: string | null;
  user: UserPublic | null;
}

export function getStoredAuth(): StoredAuth {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const userRaw = localStorage.getItem(USER_KEY);
    return {
      token: token || null,
      user: userRaw ? (JSON.parse(userRaw) as UserPublic) : null,
    };
  } catch {
    return { token: null, user: null };
  }
}

export function saveAuth(token: string, user: UserPublic) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function saveOfflineSnapshot(key: string, value: any) {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify({ value, savedAt: Date.now() }));
  } catch {
    // ignore quota errors
  }
}

export function loadOfflineSnapshot<T = any>(key: string): { value: T; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${key}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(message: string, status: number, data: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T = any>(path: string, options: RequestInit = {}, token: string | null = null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(getApiUrl(path), { ...options, headers });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data);
  }
  return data as T;
}

export const api = {
  signup: (payload: { email: string; password: string; name: string }) =>
    request<AuthResponse>('/api/auth/signup', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload: { email: string; password: string }) =>
    request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  me: (token: string) => request<{ user: UserPublic }>('/api/auth/me', {}, token),

  getMatches: () => request<{ matches: MatchState[] }>('/api/matches'),
  getMatch: (id: string) =>
    request<{ match: MatchState; summaries: InningsSummary[]; chat: ChatMessage[] }>(
      `/api/matches/${encodeURIComponent(id)}`
    ),
  getBallsSince: (id: string, since = 0) =>
    request<{ balls: BallRecord[] }>(
      `/api/matches/${encodeURIComponent(id)}/balls?since=${encodeURIComponent(since)}`
    ),

  submitPrediction: (
    id: string,
    payload: { innings: number; over: number; bucket: PredictionBucket },
    token: string
  ) =>
    request<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(id)}/predictions`,
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),
  getMyPredictions: (id: string, token: string) =>
    request<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(id)}/predictions/me`,
      {},
      token
    ),
  getLeaderboard: (id: string) =>
    request<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(id)}/leaderboard`
    ),

  getChat: (id: string) =>
    request<{ matchId: string; messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(id)}/chat`),
  sendChat: (id: string, text: string, token: string) =>
    request<{ message: ChatMessage }>(
      `/api/matches/${encodeURIComponent(id)}/chat`,
      { method: 'POST', body: JSON.stringify({ text }) },
      token
    ),

  askMatch: (id: string, question: string) =>
    request<AskResponse>(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  simulateBall: (id: string, outcome: string | null, token: string) =>
    request(
      `/api/matches/${encodeURIComponent(id)}/simulate`,
      { method: 'POST', body: JSON.stringify(outcome ? { outcome } : {}) },
      token
    ),
};
