import { http, setAccessToken } from '../lib/http';

export async function register(payload) {
  const data = await http('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRetry: true,
  });

  setAccessToken(data.accessToken);
  return data;
}

export async function login(payload) {
  const data = await http('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRetry: true,
  });

  setAccessToken(data.accessToken);
  return data;
}

export async function logout() {
  try {
    await http('/api/auth/logout', {
      method: 'POST',
      skipAuthRetry: true,
    });
  } finally {
    setAccessToken(null);
  }
}

export async function getMe() {
  return http('/api/auth/me');
}

export async function restoreSession() {
  const data = await http('/api/auth/refresh', {
    method: 'POST',
    skipAuthRetry: true,
  });

  setAccessToken(data.accessToken);
  return data;
}
