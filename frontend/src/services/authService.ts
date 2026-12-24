import { http, setAccessToken } from '../lib/http';
import type {
  AuthResponse,
  LoginPayload,
  LogoutResponse,
  MeResponse,
  RegisterPayload,
} from '@nexus/contracts';

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  const data = await http<AuthResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRetry: true,
  });

  setAccessToken(data.accessToken);
  return data;
}

export async function login(payload: LoginPayload): Promise<AuthResponse> {
  const data = await http<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRetry: true,
  });

  setAccessToken(data.accessToken);
  return data;
}

export async function logout(): Promise<void> {
  try {
    await http<LogoutResponse>('/api/auth/logout', {
      method: 'POST',
      skipAuthRetry: true,
    });
  } finally {
    setAccessToken(null);
  }
}

export async function getMe(): Promise<MeResponse> {
  return http<MeResponse>('/api/auth/me');
}

export async function restoreSession(): Promise<AuthResponse> {
  const data = await http<AuthResponse>('/api/auth/refresh', {
    method: 'POST',
    skipAuthRetry: true,
  });

  setAccessToken(data.accessToken);
  return data;
}
