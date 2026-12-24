import type { AuthResponse } from '@nexus/contracts';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

export interface HttpOptions extends RequestInit {
  skipAuthRetry?: boolean;
}

export interface HttpError extends Error {
  status?: number;
  code?: string;
  data?: unknown;
}

let accessToken: string | null = null;
let refreshPromise: Promise<AuthResponse> | null = null;

function buildUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

export function setAccessToken(token: string | null | undefined): void {
  accessToken = token || null;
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

const REFRESH_TIMEOUT_MS = 5_000;

async function doRefreshFetch(timeoutMs: number): Promise<AuthResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(buildUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    });

    const data = await parseJson<AuthResponse & { code?: string; message?: string }>(response);

    if (!response.ok) {
      const error: HttpError = new Error(getErrorMessage(data, 'Session refresh failed.'));
      error.status = response.status;
      error.code = getErrorCode(data);
      error.data = data;
      throw error;
    }

    setAccessToken(data.accessToken);
    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function refreshSession(
  timeoutMs: number = REFRESH_TIMEOUT_MS,
): Promise<AuthResponse> {
  if (!refreshPromise) {
    const run = () => {
      if (typeof navigator !== 'undefined' && navigator.locks?.request) {
        return navigator.locks.request('nexus-refresh', () => doRefreshFetch(timeoutMs));
      }
      return doRefreshFetch(timeoutMs);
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

  if (accessToken) {
    nextHeaders.set('Authorization', `Bearer ${accessToken}`);
  }

  const response = await fetch(buildUrl(path), {
    credentials: 'include',
    ...restOptions,
    headers: nextHeaders,
  });

  if (response.status === 401 && !skipAuthRetry) {
    try {
      await refreshSession();
    } catch (error) {
      setAccessToken(null);
      throw error;
    }

    return http<T>(path, {
      ...options,
      skipAuthRetry: true,
    });
  }

  const data = await parseJson<T>(response);

  if (!response.ok) {
    const error: HttpError = new Error(getErrorMessage(data, 'Request failed.'));
    error.status = response.status;
    error.code = getErrorCode(data);
    error.data = data;
    throw error;
  }

  return data;
}
