import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { FollowEntry } from '@nexus/contracts';
import {
  followListQueryOptions,
  sharingQueryOptions,
  type FollowListKind,
} from '../../../services/socialService';

export function useFollowList(kind: FollowListKind) {
  const query = useInfiniteQuery(followListQueryOptions(kind));
  // A page boundary that moved can repeat a person.
  const byId = new Map<string, FollowEntry>();
  for (const page of query.data?.pages ?? []) {
    for (const entry of page.people) byId.set(entry.person.userId, entry);
  }
  return { query, entries: [...byId.values()] };
}

/** True only once the server has said that every kind is off. */
export function useSharesNothing(): boolean {
  const sharing = useQuery(sharingQueryOptions).data?.sharing;
  return sharing !== undefined && !Object.values(sharing).some(Boolean);
}
