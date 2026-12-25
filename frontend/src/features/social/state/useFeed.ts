import { useEffect, useRef } from 'react';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { SocialFeedResponse } from '@nexus/contracts';
import {
  invalidateSocial,
  SOCIAL_FEED_QUERY_KEY,
  SOCIAL_QUERY_KEY,
  socialFeedInfiniteQueryOptions,
} from '../../../services/socialService';
import type { SocialFeedItem } from '../rules';

export function useFeed() {
  const client = useQueryClient();
  const query = useInfiniteQuery(socialFeedInfiniteQueryOptions);
  const { refetch, isFetchingNextPage } = query;
  const owesReload = useRef(false);

  // The query client only watches visibility; a window that gets the focus loads again too.
  // A focus during "Load more" would join that request, so the reload waits until it is done.
  useEffect(() => {
    const reload = () => {
      if (isFetchingNextPage) owesReload.current = true;
      else void refetch({ cancelRefetch: false });
    };
    if (owesReload.current && !isFetchingNextPage) {
      owesReload.current = false;
      reload();
    }
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [refetch, isFetchingNextPage]);

  const byId = new Map<string, SocialFeedItem>();
  for (const page of query.data?.pages ?? []) {
    for (const item of page.items) if (!byId.has(item.id)) byId.set(item.id, item);
  }

  /**
   * After a take back: cancel older loads first, so they cannot show the note again, drop the item
   * that is known to be gone, and load again. Returns the ids that are left.
   */
  async function reloadAll(goneId?: string) {
    await client.cancelQueries({ queryKey: SOCIAL_QUERY_KEY });
    if (goneId) {
      client.setQueryData<InfiniteData<SocialFeedResponse>>(SOCIAL_FEED_QUERY_KEY, (old) =>
        old && {
          ...old,
          pages: old.pages.map((page) => ({ ...page, items: page.items.filter((i) => i.id !== goneId) })),
        },
      );
    }
    await invalidateSocial(client);
    const data = client.getQueryData<InfiniteData<SocialFeedResponse>>(SOCIAL_FEED_QUERY_KEY);
    return data?.pages.flatMap((page) => page.items.map((item) => item.id)) ?? [];
  }

  return { query, items: [...byId.values()], reloadAll };
}
