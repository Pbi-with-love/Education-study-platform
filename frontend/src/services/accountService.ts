import type { OnboardingPayload, OnboardingResponse } from '@nexus/contracts';
import { http } from '../lib/http';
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

export function deleteAccount(password: string, signal?: AbortSignal): Promise<{ ok: true }> {
  return http<{ ok: true }>('/api/users/me', {
    method: 'DELETE',
    body: JSON.stringify({ password }),
    signal,
  });
}
