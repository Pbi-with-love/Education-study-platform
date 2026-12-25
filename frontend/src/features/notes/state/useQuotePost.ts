import { useQuery } from '@tanstack/react-query';
import { getPost } from '../../../services/postService';

export function useQuotePost(id: string) {
  return useQuery({
    queryKey: ['quote-consent', id],
    queryFn: ({ signal }) => getPost(id, signal),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}
