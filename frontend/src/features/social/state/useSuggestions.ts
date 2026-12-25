import { useQuery } from '@tanstack/react-query';
import { buddiesQueryOptions } from '../../../services/socialService';

export function useSuggestions() {
  const query = useQuery(buddiesQueryOptions);
  return { query, buddies: query.data?.buddies };
}
