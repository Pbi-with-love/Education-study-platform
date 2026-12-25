import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateSharePayload, ShareLink } from '@nexus/contracts';
import { errorText } from '../../../lib/errors';
import { makeShareLink, shareLinksQueryOptions, takeBackShareLink } from '../../../services/shareService';
import { shareLimitText } from '../shares';

type WriteResult =
  | { ok: true; links: ShareLink[] }
  | { ok: false; message: string };

export function useShareLinks() {
  const query = useQuery(shareLinksQueryOptions);
  const client = useQueryClient();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);

  async function write(request: () => Promise<(previous: ShareLink[]) => ShareLink[]>): Promise<WriteResult> {
    if (locked.current) return { ok: false, message: '' };
    locked.current = true;
    setBusy(true);
    const filter = { queryKey: shareLinksQueryOptions.queryKey, exact: true };
    try {
      const updated = await request();
      await client.cancelQueries(filter);
      const links = updated(client.getQueryData(shareLinksQueryOptions.queryKey)?.shares ?? []);
      client.setQueryData(shareLinksQueryOptions.queryKey, { ok: true, shares: links });
      return { ok: true, links };
    } catch (failure) {
      await client.cancelQueries(filter);
      return { ok: false, message: errorText(failure, { SHARE_LIMIT: shareLimitText }) };
    } finally {
      void client.invalidateQueries(filter);
      locked.current = false;
      setBusy(false);
    }
  }

  async function make(payload: CreateSharePayload) {
    let made: ShareLink | undefined;
    const result = await write(async () => {
      const { link } = await makeShareLink(payload);
      made = link;
      return previous => [link, ...previous.filter(existing => existing.code !== link.code)];
    });
    if (!result.ok) return result;
    return made ? { ok: true as const, link: made } : { ok: false as const, message: '' };
  }

  function takeBack(code: string) {
    return write(async () => {
      await takeBackShareLink(code);
      return previous => previous.filter(link => link.code !== code);
    });
  }

  return { query, busy, make, takeBack };
}
