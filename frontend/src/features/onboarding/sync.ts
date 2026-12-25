import type { QueryClient } from '@tanstack/react-query';
import type { OnboardingPayload, OnboardingResponse } from '@nexus/contracts';
import { saveOnboarding } from '../../services/accountService';

/** Persist onboarding answers or skip and synchronize related query caches. */
export async function persistOnboarding(
  queryClient: QueryClient,
  payload: OnboardingPayload,
): Promise<OnboardingResponse> {
  const res = await saveOnboarding(payload);
  await queryClient.cancelQueries({ queryKey: ['me', 'onboarding'] });
  queryClient.setQueryData(['me', 'onboarding'], res);
  void queryClient.invalidateQueries({ queryKey: ['me'] });
  void queryClient.invalidateQueries({ queryKey: ['rooms'] });
  return res;
}
