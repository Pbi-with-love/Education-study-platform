import { useQuery } from '@tanstack/react-query';
import { rankingQueryOptions } from '../../../services/socialService';

export function useRanking() {
  return useQuery(rankingQueryOptions);
}
