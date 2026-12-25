import type { OnboardingPayload, OnboardingResponse } from '@nexus/contracts';
import { http, refreshSession, type HttpError } from '../lib/http';
import { getTimeZone } from '../lib/timeZone';

export function getOnboarding(): Promise<OnboardingResponse> {
  return http<OnboardingResponse>('/api/users/onboarding');
}

export function saveOnboarding(payload: OnboardingPayload): Promise<OnboardingResponse> {
  return http<OnboardingResponse>('/api/users/onboarding', {
    method: 'PUT',
    body: JSON.stringify({ ...payload, timeZone: payload.timeZone ?? getTimeZone() }),
  });
}

export function exportData(signal?: AbortSignal): Promise<unknown> {
  return http<unknown>('/api/users/me/export', { signal });
}

/**
 * Deletes only the account of `userId`. The cookie may belong to someone else by now (another
 * tab), so it asks first, sends that answer's token and never lets http() refresh and repeat.
 */
export async function deleteAccount(
  userId: string,
  password: string,
  signal?: AbortSignal,
): Promise<{ ok: true }> {
  const session = await refreshSession();
  signal?.throwIfAborted();
  if (session.user.id !== userId) {
    const error: HttpError = new Error('Another account is signed in.');
    error.status = 401;
    throw error;
  }
  return http<{ ok: true }>('/api/users/me', {
    method: 'DELETE',
    body: JSON.stringify({ password }),
    headers: { Authorization: `Bearer ${session.accessToken}` },
    skipAuthRetry: true,
    signal,
  });
}
