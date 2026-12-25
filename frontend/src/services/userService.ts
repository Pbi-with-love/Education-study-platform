import { http } from '../lib/http';
import type {
  DeskResponse,
  SkillTreeResponse,
  UpdateProfilePayload,
  UpdateProfileResponse,
  UserAchievementsResponse,
  UserFeedResponse,
  UserMetricsResponse,
  UserProfileResponse,
} from '@nexus/contracts';

export function getUserProfile(): Promise<UserProfileResponse> {
  return http<UserProfileResponse>('/api/users/profile');
}

export function updateUserProfile(payload: UpdateProfilePayload): Promise<UpdateProfileResponse> {
  return http<UpdateProfileResponse>('/api/users/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function getUserMetrics(): Promise<UserMetricsResponse> {
  return http<UserMetricsResponse>('/api/users/metrics');
}

export function getUserSkillTree(): Promise<SkillTreeResponse> {
  return http<SkillTreeResponse>('/api/users/skill-tree');
}

export function getUserFeed(): Promise<UserFeedResponse> {
  return http<UserFeedResponse>('/api/users/feed');
}

export function getUserAchievements(): Promise<UserAchievementsResponse> {
  return http<UserAchievementsResponse>('/api/users/achievements');
}

export interface UpdateDeskPayload {
  slots?: (string | null)[];
  isVisible?: boolean;
  surprisesOn?: boolean;
}

export function getUserDesk(signal?: AbortSignal): Promise<DeskResponse> {
  return http<DeskResponse>('/api/users/desk', { signal });
}

export function updateUserDesk(payload: UpdateDeskPayload): Promise<DeskResponse> {
  return http<DeskResponse>('/api/users/desk', { method: 'PUT', body: JSON.stringify(payload) });
}
