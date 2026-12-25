import type { CreatePostPayload, PostResponse } from '@nexus/contracts';
import { http } from '../lib/http';

export function getPost(id: string, signal?: AbortSignal): Promise<PostResponse> {
  return http<PostResponse>(`/api/posts/${encodeURIComponent(id)}`, { signal });
}

export const POSTS_QUERY_KEY = ['posts'] as const;
export const postQueryKey = (id: string) => [...POSTS_QUERY_KEY, 'post', id] as const;

export function createPost(payload: CreatePostPayload): Promise<PostResponse> {
  return http<PostResponse>('/api/posts', { method: 'POST', body: JSON.stringify(payload) });
}
