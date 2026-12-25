import type { PostResponse } from '@nexus/contracts';
import { http } from '../lib/http';

export function getPost(id: string, signal?: AbortSignal): Promise<PostResponse> {
  return http<PostResponse>(`/api/posts/${encodeURIComponent(id)}`, { signal });
}
