import { queryOptions } from '@tanstack/react-query';
import { getKnowledgeFeed, getLastSession, getRoomLobby } from './roomService';
import { getSessionSummary } from './sessionService';
import { getTrendingTopics } from './topicService';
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
