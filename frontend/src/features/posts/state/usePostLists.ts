import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { getNotablePosts, getPosts, notablePostsKey, postsListKey } from '../../../services/postService';
import { uniqueById, useFocusRefetch } from '../../board';

export function usePostLists(mine: boolean) {
  const newest = useInfiniteQuery({
    queryKey: postsListKey(mine),
    queryFn: ({ pageParam, signal }) => getPosts(mine, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const notable = useQuery({
    queryKey: notablePostsKey,
    queryFn: ({ signal }) => getNotablePosts(signal),
    enabled: !mine,
  });
  useFocusRefetch(newest.refetch, newest.isFetchingNextPage);
  useFocusRefetch(notable.refetch, false, !mine);
  return {
    newest,
    notable,
    newestPosts: uniqueById(newest.data?.pages.flatMap((page) => page.posts) ?? []),
    notablePosts: uniqueById(notable.data?.posts ?? []),
  };
}
