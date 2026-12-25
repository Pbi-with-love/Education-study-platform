import { useEffect } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import {
  invalidateSocial,
  SOCIAL_QUERY_KEY,
  socialFeedInfiniteQueryOptions,
} from '../../../services/socialService';
import type { SocialFeedItem } from '../rules';

export function useFeed() {
  const client = useQueryClient();
  const query = useInfiniteQuery(socialFeedInfiniteQueryOptions);
  const { refetch } = query;

  // The query client only watches visibility; a window that gets the focus loads again too.
  useEffect(() => {
    const reload = () => void refetch({ cancelRefetch: false });
    window.addEventListener('focus', reload);
    return () => window.removeEventListener('focus', reload);
  }, [refetch]);

  const byId = new Map<string, SocialFeedItem>();
  for (const page of query.data?.pages ?? []) {
    for (const item of page.items) if (!byId.has(item.id)) byId.set(item.id, item);
  }

  /** After a note was taken back: cancel older loads first, so they cannot show it again. */
  async function reloadAll() {
    await client.cancelQueries({ queryKey: SOCIAL_QUERY_KEY });
    await invalidateSocial(client);
  }

  return { query, items: [...byId.values()], reloadAll };
}
