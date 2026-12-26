import { http } from '../lib/http';

export interface StudyPlanItem {
  id: string;
  text: string;
  done: boolean;
}

export interface StudyPlan {
  version: number;
  items: StudyPlanItem[];
  currentId: string | null;
}

export interface StudyPlanResponse {
  ok: true;
  plan: StudyPlan;
}

/** Fetches the authenticated user's private study plan. */
export function getStudyPlan(signal?: AbortSignal): Promise<StudyPlanResponse> {
  return http<StudyPlanResponse>('/api/users/study-plan', { signal });
}

/** Persists the authenticated user's complete private study plan. */
export function updateStudyPlan(plan: StudyPlan): Promise<StudyPlanResponse> {
  const payload: StudyPlan = {
    version: plan.version,
    items: plan.items.map((item) => ({
      id: item.id,
      text: item.text,
      done: item.done,
    })),
    currentId: plan.currentId,
  };

  return http<StudyPlanResponse>('/api/users/study-plan', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}
