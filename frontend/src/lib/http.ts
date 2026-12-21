const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

export interface HttpOptions extends RequestInit {
  skipAuthRetry?: boolean;
}

export interface HttpError extends Error {
  status?: number;
  data?: unknown;
}

interface RefreshResponse {
  accessToken?: string;
  message?: string;
}

let accessToken: string | null = null;
let refreshPromise: Promise<RefreshResponse> | null = null;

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

async function refreshAccessToken(): Promise<RefreshResponse> {
  if (!refreshPromise) {
    refreshPromise = fetch(buildUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
    })
      .then(async (response) => {
        const data = await parseJson<RefreshResponse>(response);

        if (!response.ok) {
          throw new Error(getErrorMessage(data, 'Session refresh failed.'));
        }

        setAccessToken(data.accessToken);
        return data;
      })
      .finally(() => {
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
      await refreshAccessToken();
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
    error.data = data;
    throw error;
  }

  return data;
}
