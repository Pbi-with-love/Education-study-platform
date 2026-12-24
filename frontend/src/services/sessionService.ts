import { http } from '../lib/http';
import type { SessionSummaryResponse } from '@nexus/contracts';

export function getSessionSummary(sessionId: string): Promise<SessionSummaryResponse> {
  return http<SessionSummaryResponse>(`/api/sessions/${encodeURIComponent(sessionId)}/summary`);
}
