import type { CreateSharePayload, Share, ShareLink } from '@nexus/contracts';
import { queryOptions } from '@tanstack/react-query';
import { http } from '../lib/http';

interface PublicShareResponse {
  ok: true;
  share: Share;
}

interface ShareLinksResponse { ok: true; shares: ShareLink[] }
interface MakeShareResponse { ok: true; link: ShareLink }

export const shareLinksQueryOptions = queryOptions({
  queryKey: ['me', 'shares'],
  queryFn: ({ signal }) => http<ShareLinksResponse>('/api/users/shares', { signal }),
});

export function makeShareLink(payload: CreateSharePayload) {
  return http<MakeShareResponse>('/api/users/shares', { method: 'POST', body: JSON.stringify(payload) });
}

export function takeBackShareLink(code: string) {
  return http<{ ok: true }>(`/api/users/shares/${encodeURIComponent(code)}`, { method: 'DELETE' });
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

async function getPublicShare(code: string): Promise<PublicShareResponse> {
  const response = await fetch(`${API_BASE_URL}/api/shares/${encodeURIComponent(code)}`, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error('Could not load this.'), { code: result?.code });
  return result;
}

export function publicShareQueryOptions(code: string) {
  return queryOptions({
    queryKey: ['share', code],
    // Let the same anonymous read finish across a StrictMode remount.
    queryFn: () => getPublicShare(code),
    gcTime: 0,
    retry: false,
  });
}
