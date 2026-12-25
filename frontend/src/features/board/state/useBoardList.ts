import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { boardListQueryOptions, type BoardListFilters } from '../../../services/boardService';
import { topicsQueryOptions } from '../../../services/queries';
import { uniqueById } from '../rules';
import { useFocusRefetch } from './useFocusRefetch';

export function useBoardTopics() {
  const query = useQuery(topicsQueryOptions);
  return {
    topics: query.data?.topics ?? [],
    isFetched: query.isFetched,
    isSuccess: query.isSuccess,
  };
}

export function useBoardList(filters: BoardListFilters) {
  const query = useInfiniteQuery(boardListQueryOptions(filters));
  useFocusRefetch(query.refetch, query.isFetchingNextPage);
  const questions = uniqueById(query.data?.pages.flatMap((p) => p.questions) ?? []);
  return { query, questions };
}
