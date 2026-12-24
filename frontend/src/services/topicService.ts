import { http } from '../lib/http';
import type { TrendingTopicsResponse } from '@nexus/contracts';

export function getTrendingTopics(): Promise<TrendingTopicsResponse> {
  return http<TrendingTopicsResponse>('/api/topics/trending');
}
