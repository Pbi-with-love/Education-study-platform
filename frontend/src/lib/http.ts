import type { AuthResponse } from '@nexus/contracts';
import { getTimeZone } from './timeZone';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

interface HttpOptions extends RequestInit {
  skipAuthRetry?: boolean;
}

export interface HttpError extends Error {
  status?: number;
  code?: string;
  data?: unknown;
  requestId?: string;
}

let accessToken: string | null = null;
// The user this page is showing; a refresh may answer for whoever signed in since (another tab).
let sessionUserId: string | null = null;
let refreshPromise: Promise<AuthResponse> | null = null;

function buildUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

/** A null token is the page ending its session, so its user is forgotten too. */
export function setAccessToken(token: string | null | undefined, userId?: string): void {
  accessToken = token || null;
  sessionUserId = accessToken ? (userId ?? sessionUserId) : null;
}

export function getAccessToken(): string | null {
  return accessToken;
}

async function parseJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  // shortcut: empty response body parses to {} per the HTTP client contract
  return (text ? JSON.parse(text) : {}) as T;
}

function getErrorMessage(data: unknown, fallback: string): string {
  if (typeof data === 'object' && data !== null && 'message' in data) {
    const { message } = data as { message?: unknown };
    if (typeof message === 'string' && message) {
      return message;
    }
  }
  return fallback;
}

function getErrorCode(data: unknown): string | undefined {
  if (typeof data === 'object' && data !== null && 'code' in data) {
    const { code } = data as { code?: unknown };
    if (typeof code === 'string' && code) {
      return code;
    }
  }
  return undefined;
}

function toHttpError(response: Response, data: unknown, fallback: string): HttpError {
  const error: HttpError = new Error(getErrorMessage(data, fallback));
  error.status = response.status;
  error.code = getErrorCode(data);
  error.data = data;
  error.requestId = response.headers?.get('X-Request-Id') || undefined;
  return error;
}

function sessionEnded(): HttpError {
  const error: HttpError = new Error('Your session has ended. Please log in again.');
  error.status = 401;
  return error;
}

const REFRESH_TIMEOUT_MS = 5_000;

async function doRefreshFetch(
  timeoutMs: number,
  startedAs: string | null,
): Promise<AuthResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const timeZone = getTimeZone();

  try {
    const response = await fetch(buildUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(timeZone ? { timeZone } : {}),
      signal: controller.signal,
    });

    const data = await parseJson<AuthResponse & { code?: string; message?: string }>(response);

    if (!response.ok) {
      throw toHttpError(response, data, 'Session refresh failed.');
    }

    // Logged out, or somebody else logged in, while this was on its way.
    if (sessionUserId !== startedAs) throw sessionEnded();

    const userId = data.user?.id;
    if (sessionUserId && userId && userId !== sessionUserId) {
      accessToken = null;
      throw sessionEnded();
    }

    setAccessToken(data.accessToken, userId);
    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function refreshSession(
  timeoutMs: number = REFRESH_TIMEOUT_MS,
): Promise<AuthResponse> {
  if (!refreshPromise) {
    // Taken before the lock: the session may end while another tab holds it.
    const startedAs = sessionUserId;
    const run = () => {
      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        return navigator.locks.request('nexus-refresh', () => doRefreshFetch(timeoutMs, startedAs));
      }
      return doRefreshFetch(timeoutMs, startedAs);
    };

    refreshPromise = run().finally(() => {
      refreshPromise = null;
    });
  }

  return refreshPromise;
}

export async function http<T = unknown>(path: string, options: HttpOptions = {}): Promise<T> {
  const { headers, skipAuthRetry, ...restOptions } = options;
  const nextHeaders = new Headers(headers || {});

  if (!nextHeaders.has('Content-Type') && !(restOptions.body instanceof FormData)) {
    nextHeaders.set('Content-Type', 'application/json');
  }

  // A caller's own Authorization wins: it is bound to the user it checked.
  if (accessToken && !nextHeaders.has('Authorization')) {
    nextHeaders.set('Authorization', `Bearer ${accessToken}`);
  }

  const startedAs = sessionUserId;
  const outlivedSession = () => startedAs !== null && sessionUserId !== startedAs;

  const response = await fetch(buildUrl(path), {
    credentials: 'include',
    ...restOptions,
    headers: nextHeaders,
  });

  if (response.status === 401 && !skipAuthRetry) {
    if (outlivedSession()) throw sessionEnded();

    try {
      await refreshSession();
    } catch (error) {
      // Not setAccessToken(null): the page still shows its user, so keep refusing others.
      // A token from a login made meanwhile stays.
      if (sessionUserId === startedAs) accessToken = null;
      throw error;
    }
    if (outlivedSession()) throw sessionEnded();

    return http<T>(path, {
      ...options,
      skipAuthRetry: true,
    });
  }

  const data = await parseJson<T>(response);

  if (!response.ok) {
    throw toHttpError(response, data, 'Request failed.');
  }

  return data;
}
