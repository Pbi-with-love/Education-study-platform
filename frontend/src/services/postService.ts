import type { CreatePostPayload, NotablePostsResponse, PostMarkResponse, PostResponse, PostsResponse, PostReportPayload, ReportResponse, UpdatePostPayload } from '@nexus/contracts';
import { http } from '../lib/http';

export function getPost(id: string, signal?: AbortSignal): Promise<PostResponse> {
  return http<PostResponse>(`/api/posts/${encodeURIComponent(id)}`, { signal });
}

export const POSTS_QUERY_KEY = ['posts'] as const;
export const postQueryKey = (id: string) => [...POSTS_QUERY_KEY, 'post', id] as const;

export function createPost(payload: CreatePostPayload): Promise<PostResponse> {
  return http<PostResponse>('/api/posts', { method: 'POST', body: JSON.stringify(payload) });
}

export const postsListKey = (mine: boolean) => [...POSTS_QUERY_KEY, 'list', { mine }] as const;
export const notablePostsKey = [...POSTS_QUERY_KEY, 'notable'] as const;

export function getPosts(mine: boolean, before: string | null, signal?: AbortSignal): Promise<PostsResponse> {
  const search = new URLSearchParams();
  if (mine) search.set('mine', 'true');
  if (before) search.set('before', before);
  return http<PostsResponse>(`/api/posts${search.size ? `?${search}` : ''}`, { signal });
}

export function getNotablePosts(signal?: AbortSignal): Promise<NotablePostsResponse> {
  return http<NotablePostsResponse>('/api/posts/notable', { signal });
}

export function setPostHelpful(id: string, mark: boolean): Promise<PostMarkResponse> {
  return http<PostMarkResponse>(`/api/posts/${encodeURIComponent(id)}/helpful`, {
    method: mark ? 'PUT' : 'DELETE',
  });
}

export function updatePost(id: string, payload: UpdatePostPayload): Promise<PostResponse> {
  return http<PostResponse>(`/api/posts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
}

export function deletePost(id: string): Promise<{ ok: true }> {
  return http<{ ok: true }>(`/api/posts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function reportPost(payload: PostReportPayload): Promise<ReportResponse> {
  return http<ReportResponse>('/api/reports', { method: 'POST', body: JSON.stringify(payload) });
}
