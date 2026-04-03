const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

let accessToken = null;
let refreshPromise = null;

function buildUrl(path) {
  return `${API_BASE_URL}${path}`;
}

export function setAccessToken(token) {
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

async function parseJson(response) {
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

async function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = fetch(buildUrl('/api/auth/refresh'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
    })
      .then(async (response) => {
        const data = await parseJson(response);

        if (!response.ok) {
          throw new Error(data.message || 'Session refresh failed.');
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

export async function http(path, options = {}) {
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

    return http(path, {
      ...options,
      skipAuthRetry: true,
    });
  }

  const data = await parseJson(response);

  if (!response.ok) {
    const error = new Error(data.message || 'Request failed.');
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}
