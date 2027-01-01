import { queryOptions } from '@tanstack/react-query';
import { getOnboarding } from './accountService';
import { getHallRooms } from './hallService';
import { getKnowledgeFeed, getLastSession, getRoomLobby, getRoomPreview, getRooms } from './roomService';
import { getSessionSummary } from './sessionService';
import { getTopics, getTrendingTopics } from './topicService';
import {
  getUserAchievements,
  getUserDesk,
  getUserFeed,
  getUserMetrics,
  getUserProfile,
  getUserSkillTree,
} from './userService';

export const roomLobbyQueryOptions = queryOptions({
  queryKey: ['rooms', 'lobby'],
  queryFn: getRoomLobby,
});

export const hallRoomsQueryOptions = queryOptions({
  queryKey: ['rooms', 'hall'],
  queryFn: async ({ signal }) => {
    try {
      return await getHallRooms(signal);
    } catch (error) {
      // A backend without the route yet: the first unfiltered page of public rooms.
      if ((error as { status?: number }).status !== 404) throw error;
      return (await getRooms({})).publicRooms;
    }
  },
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

export function roomPreviewQueryOptions(room: string, inviteCode?: string) {
  return queryOptions({
    queryKey: ['rooms', 'preview', room, inviteCode ?? null],
    queryFn: () => getRoomPreview(room, inviteCode),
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

export const topicsQueryOptions = queryOptions({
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

export const userDeskQueryOptions = queryOptions({
  queryKey: ['me', 'desk'],
  queryFn: ({ signal }) => getUserDesk(signal),
});
