import type {
  CareerBundle,
  CloudSavePayload,
  GameModeId,
  GlobalLeaderboardEntry,
  PlayerProgression,
  ServerAccountUser,
  WorldId,
} from '@bastion/shared';

export type { CloudSavePayload, GlobalLeaderboardEntry, ServerAccountUser };

const API_BASE = (
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) ||
  ''
).replace(/\/+$/, '');

function apiUrl(route: string): string {
  return `${API_BASE}${route}`;
}

// Keep Bearer session token strictly in JS module memory (never localStorage/sessionStorage).
let memoryAuthToken: string | null = null;
let memoryAuthUser: ServerAccountUser | null = null;

export function getActiveServerUser(): ServerAccountUser | null {
  return memoryAuthUser;
}

export function isServerAuthenticated(): boolean {
  return Boolean(memoryAuthToken && memoryAuthUser);
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }
  return headers;
}

export async function checkServerHealth(): Promise<boolean> {
  try {
    const res = await fetch(apiUrl('/api/health'), { cache: 'no-store' });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean };
    return Boolean(data.ok);
  } catch {
    return false;
  }
}

export async function registerServerAccount(
  callsign: string,
  password: string,
): Promise<
  { ok: true; user: ServerAccountUser } | { ok: false; error: string; offline?: boolean }
> {
  try {
    const res = await fetch(apiUrl('/api/auth/register'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callsign, password }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      user?: ServerAccountUser;
      token?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.user || !data.token) {
      return { ok: false, error: data.error || 'Registration failed.' };
    }
    memoryAuthToken = data.token;
    memoryAuthUser = data.user;
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'Server unreachable (offline mode).', offline: true };
  }
}

export async function loginServerAccount(
  callsign: string,
  password: string,
): Promise<
  { ok: true; user: ServerAccountUser } | { ok: false; error: string; offline?: boolean }
> {
  try {
    const res = await fetch(apiUrl('/api/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callsign, password }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      user?: ServerAccountUser;
      token?: string;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.user || !data.token) {
      return { ok: false, error: data.error || 'Sign in failed.' };
    }
    memoryAuthToken = data.token;
    memoryAuthUser = data.user;
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: 'Server unreachable (offline mode).', offline: true };
  }
}

export async function logoutServerAccount(): Promise<void> {
  const token = memoryAuthToken;
  memoryAuthToken = null;
  memoryAuthUser = null;
  if (!token) return;
  try {
    await fetch(apiUrl('/api/auth/logout'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Best-effort server sign-out
  }
}

export async function pullCloudSave(): Promise<
  { ok: true; save: CloudSavePayload | null } | { ok: false; error: string }
> {
  if (!memoryAuthToken) return { ok: false, error: 'Not signed in.' };
  try {
    const res = await fetch(apiUrl('/api/sync'), {
      method: 'GET',
      headers: authHeaders(),
      cache: 'no-store',
    });
    const data = (await res.json()) as {
      ok?: boolean;
      save?: CloudSavePayload | null;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Failed to fetch cloud save.' };
    }
    return { ok: true, save: data.save ?? null };
  } catch {
    return { ok: false, error: 'Server unreachable.' };
  }
}

export async function pushCloudSave(
  progression: PlayerProgression,
  career: CareerBundle,
): Promise<{ ok: true; updatedAt: number } | { ok: false; error: string }> {
  if (!memoryAuthToken) return { ok: false, error: 'Not signed in.' };
  try {
    const res = await fetch(apiUrl('/api/sync'), {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ progression, career }),
    });
    const data = (await res.json()) as { ok?: boolean; updatedAt?: number; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Failed to upload cloud save.' };
    }
    return { ok: true, updatedAt: data.updatedAt ?? Date.now() };
  } catch {
    return { ok: false, error: 'Server unreachable.' };
  }
}

export async function fetchGlobalLeaderboard(
  modeFilter?: string,
): Promise<{ ok: true; entries: GlobalLeaderboardEntry[] } | { ok: false; error: string }> {
  try {
    const query =
      modeFilter && modeFilter !== 'all' ? `?mode=${encodeURIComponent(modeFilter)}` : '';
    const res = await fetch(apiUrl(`/api/leaderboard${query}`), { cache: 'no-store' });
    const data = (await res.json()) as {
      ok?: boolean;
      entries?: GlobalLeaderboardEntry[];
      error?: string;
    };
    if (!res.ok || !data.ok || !Array.isArray(data.entries)) {
      return { ok: false, error: data.error || 'Failed to load leaderboard.' };
    }
    return { ok: true, entries: data.entries };
  } catch {
    return { ok: false, error: 'Global leaderboard offline.' };
  }
}

export async function postGlobalLeaderboardScore(payload: {
  prestigeLevel: number;
  score: number;
  kills: number;
  headshots: number;
  accuracyPercent: number;
  modeId: GameModeId;
  worldId: WorldId;
  outcome: 'victory' | 'defeat';
}): Promise<{ ok: true; entry: GlobalLeaderboardEntry } | { ok: false; error: string }> {
  if (!memoryAuthToken) {
    return { ok: false, error: 'Sign in to post to global leaderboard.' };
  }
  try {
    const res = await fetch(apiUrl('/api/leaderboard'), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      entry?: GlobalLeaderboardEntry;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.entry) {
      return { ok: false, error: data.error || 'Failed to submit global score.' };
    }
    return { ok: true, entry: data.entry };
  } catch {
    return { ok: false, error: 'Server unreachable.' };
  }
}
