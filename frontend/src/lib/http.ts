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
  if (accessToken) blocked = false;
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

export type Refusal = { code: 'SUSPENDED'; until: string | null } | { code: 'NOT_ADMIN' };

let refusalListener: ((refusal: Refusal) => void) | null = null;
// After a suspension no request leaves until somebody has a token again.
let blocked = false;
let suspensions = 0;

export function setRefusalListener(listener: ((refusal: Refusal) => void) | null): void {
  refusalListener = listener;
}

/** Ends the session of a suspended account. The socket reports it here too. */
export function reportSuspension(until: string | null): void {
  setAccessToken(null);
  blocked = true;
  suspensions += 1;
  refusalListener?.({ code: 'SUSPENDED', until });
}

/** `sentToken` tells a late answer for an earlier session from one for this session. */
function noteRefusal(error: HttpError, sentToken: string | null): void {
  if (sentToken !== accessToken) return;
  if (error.code === 'SUSPENDED') {
    const until = (error.data as { until?: unknown } | null)?.until;
    reportSuspension(typeof until === 'string' ? until : null);
  } else if (error.code === 'NOT_ADMIN') {
    refusalListener?.({ code: 'NOT_ADMIN' });
  }
}

function suspendedError(): HttpError {
  return Object.assign(new Error('This account is suspended.'), { status: 403, code: 'SUSPENDED' });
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
  const sentToken = accessToken;
  const seenSuspensions = suspensions;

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
      const error = toHttpError(response, data, 'Session refresh failed.');
      noteRefusal(error, sentToken);
      throw error;
    }

    // Sent before the account was suspended: it must not bring the session back.
    if (seenSuspensions !== suspensions) throw suspendedError();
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
  // Login and logout skip the retry, and pass.
  if (blocked && !skipAuthRetry) throw suspendedError();
  const nextHeaders = new Headers(headers || {});

  if (!nextHeaders.has('Content-Type') && !(restOptions.body instanceof FormData)) {
    nextHeaders.set('Content-Type', 'application/json');
  }

  // A caller's own Authorization wins: it is bound to the user it checked.
  if (accessToken && !nextHeaders.has('Authorization')) {
    nextHeaders.set('Authorization', `Bearer ${accessToken}`);
  }

  const sentToken = accessToken;
  const startedAs = sessionUserId;
  const outlivedSession = () => startedAs !== null && sessionUserId !== startedAs;

  const response = await fetch(buildUrl(path), {
    credentials: 'include',
    ...restOptions,
    headers: nextHeaders,
  });

  if (response.status === 401 && !skipAuthRetry && !blocked) {
    if (outlivedSession()) throw sessionEnded();

    try {
      await refreshSession();
    } catch (error) {
      // Not setAccessToken(null): the page still shows its user, so keep refusing others.
      // A token from a login made meanwhile stays.
      if (sessionUserId === startedAs) accessToken = null;
      throw error;
    }
    // Suspended while the refresh was running: the retry would skip the gate.
    if (blocked) throw suspendedError();
    if (outlivedSession()) throw sessionEnded();

    return http<T>(path, {
      ...options,
      skipAuthRetry: true,
    });
  }

  const data = await parseJson<T>(response);

  if (!response.ok) {
    const error = toHttpError(response, data, 'Request failed.');
    noteRefusal(error, sentToken);
    throw error;
  }

  return data;
}
