import { http } from '../lib/http';
import type { TrendingTopicsResponse } from '../types/api';

export function getTrendingTopics(): Promise<TrendingTopicsResponse> {
  return http<TrendingTopicsResponse>('/api/topics/trending');
}
