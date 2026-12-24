import { http } from '../lib/http';
import type { TopicsResponse, TrendingTopicsResponse } from '@nexus/contracts';

export function getTrendingTopics(): Promise<TrendingTopicsResponse> {
  return http<TrendingTopicsResponse>('/api/topics/trending');
}

export function getTopics(): Promise<TopicsResponse> {
  return http<TopicsResponse>('/api/topics');
}
