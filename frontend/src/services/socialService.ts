import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import type {
  BuddiesResponse,
  BuddySwitchResponse,
  FollowListResponse,
  RankingResponse,
  RankingSwitchResponse,
  Sharing,
  SharingResponse,
  SocialFeedResponse,
  SocialProfileResponse,
} from '@nexus/contracts';
import { msUntil } from '../lib/date';
import { http } from '../lib/http';

export const SOCIAL_QUERY_KEY = ['social'] as const;
export const SOCIAL_SHARING_QUERY_KEY = ['social', 'sharing'] as const;
export const SOCIAL_RANKING_QUERY_KEY = ['social', 'ranking'] as const;
export const SOCIAL_BUDDIES_QUERY_KEY = ['social', 'buddies'] as const;
export const SOCIAL_FEED_QUERY_KEY = ['social', 'feed'] as const;
export const SOCIAL_FOLLOWING_QUERY_KEY = ['social', 'following'] as const;
export const SOCIAL_FOLLOWERS_QUERY_KEY = ['social', 'followers'] as const;
export const SOCIAL_REMOVED_QUERY_KEY = ['social', 'removed'] as const;
export const socialPersonQueryKey = (userId: string) => ['social', 'person', userId] as const;

export function getSharing(): Promise<SharingResponse> {
  return http<SharingResponse>('/api/social/sharing');
}

export function updateSharing(patch: Partial<Sharing>): Promise<SharingResponse> {
  return http<SharingResponse>('/api/social/sharing', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function getBuddies(): Promise<BuddiesResponse> {
  return http<BuddiesResponse>('/api/social/buddies');
}

export function updateBuddies(on: boolean): Promise<BuddySwitchResponse> {
  return http<BuddySwitchResponse>('/api/social/buddies', {
    method: 'PUT',
    body: JSON.stringify({ on }),
  });
}

export function updateRanking(on: boolean): Promise<RankingSwitchResponse> {
  return http<RankingSwitchResponse>('/api/social/ranking', {
    method: 'PUT',
    body: JSON.stringify({ on }),
  });
}

export function dismissBuddy(userId: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/social/buddies/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function getPersonProfile(userId: string): Promise<SocialProfileResponse> {
  return http<SocialProfileResponse>(`/api/social/people/${encodeURIComponent(userId)}`);
}

export function followPerson(userId: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/social/following/${encodeURIComponent(userId)}`, {
    method: 'PUT',
  });
}

export function unfollowPerson(userId: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/social/following/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function getFollowing(before?: string): Promise<FollowListResponse> {
  const path = before
    ? `/api/social/following?before=${encodeURIComponent(before)}`
    : '/api/social/following';
  return http<FollowListResponse>(path);
}

export function getFollowers(before?: string): Promise<FollowListResponse> {
  const path = before
    ? `/api/social/followers?before=${encodeURIComponent(before)}`
    : '/api/social/followers';
  return http<FollowListResponse>(path);
}

export function removeFollower(userId: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/social/followers/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function getRemovedFollowers(before?: string): Promise<FollowListResponse> {
  const path = before
    ? `/api/social/removed?before=${encodeURIComponent(before)}`
    : '/api/social/removed';
  return http<FollowListResponse>(path);
}

export function allowFollowerAgain(userId: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/social/removed/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function getSocialFeed(before?: string): Promise<SocialFeedResponse> {
  const path = before
    ? `/api/social/feed?before=${encodeURIComponent(before)}`
    : '/api/social/feed';
  return http<SocialFeedResponse>(path);
}

export const sharingQueryOptions = queryOptions({
  queryKey: SOCIAL_SHARING_QUERY_KEY,
  queryFn: getSharing,
});

export const buddiesQueryOptions = queryOptions({
  queryKey: SOCIAL_BUDDIES_QUERY_KEY,
  queryFn: getBuddies,
});

export const rankingQueryOptions = queryOptions({
  queryKey: SOCIAL_RANKING_QUERY_KEY,
  queryFn: ({ signal }) => http<RankingResponse>('/api/social/ranking', { signal }),
  gcTime: 0,
  refetchOnWindowFocus: true,
  refetchInterval: ({ state }) => state.data ? msUntil(state.data.ranking.week.endsAt) : false,
});

export function socialPersonQueryOptions(userId: string) {
  return queryOptions({
    queryKey: socialPersonQueryKey(userId),
    queryFn: () => getPersonProfile(userId),
    retry: false,
  });
}

export const socialFeedInfiniteQueryOptions = infiniteQueryOptions({
  queryKey: SOCIAL_FEED_QUERY_KEY,
  queryFn: ({ pageParam }) => getSocialFeed(pageParam),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
});

const followLists = {
  following: { queryKey: SOCIAL_FOLLOWING_QUERY_KEY, get: getFollowing },
  followers: { queryKey: SOCIAL_FOLLOWERS_QUERY_KEY, get: getFollowers },
  removed: { queryKey: SOCIAL_REMOVED_QUERY_KEY, get: getRemovedFollowers },
};

export type FollowListKind = keyof typeof followLists;

export function followListQueryOptions(kind: FollowListKind) {
  const { queryKey, get } = followLists[kind];
  return infiniteQueryOptions({
    queryKey,
    queryFn: ({ pageParam }) => get(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

export function invalidateSocial(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: SOCIAL_QUERY_KEY });
}
