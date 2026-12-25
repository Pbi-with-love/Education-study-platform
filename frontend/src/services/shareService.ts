import type { Share } from '@nexus/contracts';
import { queryOptions } from '@tanstack/react-query';

interface PublicShareResponse {
  ok: true;
  share: Share;
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000';

async function getPublicShare(code: string, signal: AbortSignal): Promise<PublicShareResponse> {
  const response = await fetch(`${API_BASE_URL}/api/shares/${encodeURIComponent(code)}`, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal,
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error('Could not load this.'), { code: result?.code });
  return result;
}

export function publicShareQueryOptions(code: string) {
  return queryOptions({
    queryKey: ['share', code],
    queryFn: ({ signal }) => getPublicShare(code, signal),
    gcTime: 0,
    retry: false,
  });
}
