import { queryOptions } from '@tanstack/react-query';
import { getOnboarding } from './accountService';
import { getKnowledgeFeed, getLastSession, getRoomLobby, getRoomPreview, getRooms } from './roomService';
import { getSessionSummary } from './sessionService';
import { getTopics, getTrendingTopics } from './topicService';
import {
  getUserAchievements,
  getUserFeed,
  getUserMetrics,
  getUserProfile,
  getUserSkillTree,
} from './userService';

export const roomLobbyQueryOptions = queryOptions({
  queryKey: ['rooms', 'lobby'],
  queryFn: getRoomLobby,
});

export function roomsQueryOptions(filters: {
  q?: string;
  topic?: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
  state?: 'open' | 'focusing' | 'break';
  sort?: 'popular' | 'for_you';
  page?: number;
}) {
  return queryOptions({
    queryKey: ['rooms', 'lobby', filters],
    queryFn: () => getRooms(filters),
  });
}

export function roomPreviewQueryOptions(room: string) {
  return queryOptions({
    queryKey: ['rooms', 'preview', room],
    queryFn: () => getRoomPreview(room),
    retry: false,
    refetchInterval: 5_000,
  });
}

export const lastSessionQueryOptions = queryOptions({
  queryKey: ['rooms', 'last-session'],
  queryFn: getLastSession,
});

export const knowledgeFeedQueryOptions = queryOptions({
  queryKey: ['rooms', 'knowledge-feed'],
  queryFn: getKnowledgeFeed,
});

export const trendingTopicsQueryOptions = queryOptions({
  queryKey: ['topics', 'trending'],
  queryFn: getTrendingTopics,
});

export const allTopicsQueryOptions = queryOptions({
  queryKey: ['topics', 'all'],
  queryFn: getTopics,
});

export const onboardingQueryOptions = queryOptions({
  queryKey: ['me', 'onboarding'],
  queryFn: getOnboarding,
});

export const userProfileQueryOptions = queryOptions({
  queryKey: ['me', 'profile'],
  queryFn: getUserProfile,
});

export const userMetricsQueryOptions = queryOptions({
  queryKey: ['me', 'metrics'],
  queryFn: getUserMetrics,
});

export const userSkillTreeQueryOptions = queryOptions({
  queryKey: ['me', 'skill-tree'],
  queryFn: getUserSkillTree,
});

export const userFeedQueryOptions = queryOptions({
  queryKey: ['me', 'feed'],
  queryFn: getUserFeed,
});

export const userAchievementsQueryOptions = queryOptions({
  queryKey: ['me', 'achievements'],
  queryFn: getUserAchievements,
});

export function sessionSummaryQueryOptions(sessionId: string) {
  return queryOptions({
    queryKey: ['sessions', sessionId, 'summary'],
    queryFn: () => getSessionSummary(sessionId),
  });
}
