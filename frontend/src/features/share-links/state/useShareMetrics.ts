import { useQuery } from '@tanstack/react-query';
import { userMetricsQueryOptions } from '../../../services/queries';

export function useShareMetrics() {
  return useQuery({ ...userMetricsQueryOptions, refetchOnMount: 'always' });
}
