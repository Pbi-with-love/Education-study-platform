import { useCallback, useRef, useState } from 'react';
import { useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from '@tanstack/react-query';
import type {
  BuddiesResponse,
  FollowListResponse,
  SocialFeedResponse,
  SocialProfile,
  SocialProfileResponse,
} from '@nexus/contracts';
import { errorText } from '../../../lib/errors';
import type { HttpError } from '../../../lib/http';
import {
  allowFollowerAgain,
  dismissBuddy,
  followPerson,
  invalidateSocial,
  removeFollower,
  SOCIAL_BUDDIES_QUERY_KEY,
  SOCIAL_FEED_QUERY_KEY,
  SOCIAL_FOLLOWERS_QUERY_KEY,
  SOCIAL_FOLLOWING_QUERY_KEY,
  SOCIAL_QUERY_KEY,
  SOCIAL_REMOVED_QUERY_KEY,
  socialPersonQueryKey,
  unfollowPerson,
} from '../../../services/socialService';

export type SocialCommand = 'follow' | 'unfollow' | 'remove' | 'allow' | 'dismiss';

export type SocialCommandResult = { ok: true } | { ok: false; message: string };

function dropFromList(client: QueryClient, key: QueryKey, userId: string) {
  client.setQueryData<InfiniteData<FollowListResponse>>(key, (old) =>
    old && {
      ...old,
      pages: old.pages.map((page) => ({
        ...page,
        people: page.people.filter((entry) => entry.person.userId !== userId),
      })),
    },
  );
}

function patchProfile(client: QueryClient, userId: string, patch: Partial<SocialProfile>) {
  client.setQueryData<SocialProfileResponse>(socialPersonQueryKey(userId), (old) =>
    old && { ...old, profile: { ...old.profile, ...patch } },
  );
}

function dropSuggestion(client: QueryClient, userId: string) {
  client.setQueryData<BuddiesResponse>(SOCIAL_BUDDIES_QUERY_KEY, (old) =>
    old && {
      ...old,
      buddies: {
        ...old.buddies,
        people: old.buddies.people.filter((buddy) => buddy.person.userId !== userId),
      },
    },
  );
}

const COMMANDS: Record<
  SocialCommand,
  { send: (userId: string) => Promise<unknown>; write: (client: QueryClient, userId: string) => void }
> = {
  follow: {
    send: followPerson,
    write: (client, userId) => {
      patchProfile(client, userId, { isFollowing: true });
      dropSuggestion(client, userId);
    },
  },
  unfollow: {
    send: unfollowPerson,
    write: (client, userId) => {
      patchProfile(client, userId, { isFollowing: false });
      dropFromList(client, SOCIAL_FOLLOWING_QUERY_KEY, userId);
      client.setQueryData<InfiniteData<SocialFeedResponse>>(SOCIAL_FEED_QUERY_KEY, (old) =>
        old && {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.filter((item) => item.person.userId !== userId),
          })),
        },
      );
    },
  },
  remove: {
    send: removeFollower,
    write: (client, userId) => {
      patchProfile(client, userId, { isRemoved: true, followsMe: false });
      dropFromList(client, SOCIAL_FOLLOWERS_QUERY_KEY, userId);
    },
  },
  allow: {
    send: allowFollowerAgain,
    write: (client, userId) => {
      patchProfile(client, userId, { isRemoved: false });
      dropFromList(client, SOCIAL_REMOVED_QUERY_KEY, userId);
    },
  },
  dismiss: { send: dismissBuddy, write: dropSuggestion },
};

/**
 * Follow, unfollow, remove, allow and dismiss: one request per person at a time, the change after
 * the answer, and a fresh load after any answer. Older loads are cancelled so they cannot undo it.
 */
export function useSocialCommand() {
  const client = useQueryClient();
  const inFlight = useRef<Set<string>>(new Set());
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());

  const run = useCallback(
    async (command: SocialCommand, userId: string): Promise<SocialCommandResult | null> => {
      if (inFlight.current.has(userId)) return null;
      inFlight.current.add(userId);
      setBusyIds(new Set(inFlight.current));
      const { send, write } = COMMANDS[command];
      let failure: HttpError | null = null;
      try {
        await send(userId);
      } catch (error) {
        failure = error as HttpError;
      }
      await client.cancelQueries({ queryKey: SOCIAL_QUERY_KEY });
      if (!failure) write(client, userId);
      void invalidateSocial(client);
      inFlight.current.delete(userId);
      setBusyIds(new Set(inFlight.current));
      if (!failure) return { ok: true };
      return {
        ok: false,
        message: errorText(
          failure,
          command === 'follow'
            ? { RATE_LIMITED: 'You tried to follow many people. Wait 10 minutes and try again.' }
            : {},
        ),
      };
    },
    [client],
  );

  return { run, busyIds };
}
