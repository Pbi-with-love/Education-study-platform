import { useCallback, useMemo, useState } from 'react';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { GroupMessage, GroupMessagesResponse, ReportPayload } from '@nexus/contracts';
import {
  deleteGroupMessage,
  groupMessagesQueryKey,
  groupMessagesQueryOptions,
} from '../../../services/groupService';
import { sendReport } from '../../../services/moderationService';
import type { ReportSubmitResult } from '../../chat';
import { groupChatErrorText } from '../texts';
import { useGroupOutbox } from './GroupChatProvider';

export function useGroupChat(groupId: string) {
  const queryClient = useQueryClient();
  const outbox = useGroupOutbox(groupId);
  const query = useInfiniteQuery(groupMessagesQueryOptions(groupId));
  const [olderFailed, setOlderFailed] = useState(false);
  const [lastOlderAddedCount, setLastOlderAddedCount] = useState<number | null>(null);
  const [reachedStart, setReachedStart] = useState(false);

  const messages = useMemo<GroupMessage[]>(() => {
    const pages = query.data?.pages ?? [];
    if (pages.length === 0) return [];
    const seen = new Set<string>();
    const flat: GroupMessage[] = [];
    for (let i = pages.length - 1; i >= 0; i -= 1) {
      for (const msg of pages[i].messages) {
        if (seen.has(msg.id)) continue;
        seen.add(msg.id);
        flat.push(msg);
      }
    }
    return flat;
  }, [query.data]);

  const loadOlder = useCallback(async () => {
    if (!query.hasNextPage || query.isFetchingNextPage) return;
    setOlderFailed(false);
    const prevCount = messages.length;
    const res = await query.fetchNextPage();
    if (res.isError) {
      setOlderFailed(true);
      return;
    }
    const nextPages = res.data?.pages ?? [];
    const ids = new Set<string>();
    for (const p of nextPages) {
      for (const m of p.messages) ids.add(m.id);
    }
    setLastOlderAddedCount(Math.max(0, ids.size - prevCount));
    const oldestPage = nextPages[nextPages.length - 1];
    if (oldestPage && !oldestPage.hasMore) {
      setReachedStart(true);
    }
  }, [messages.length, query]);

  const removeMessage = useCallback(
    async (messageId: string): Promise<{ ok: true } | { ok: false; message: string }> => {
      try {
        await deleteGroupMessage(groupId, messageId);
        queryClient.setQueryData<InfiniteData<GroupMessagesResponse>>(
          groupMessagesQueryKey(groupId),
          (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            pages: prev.pages.map((page) => ({
              ...page,
              messages: page.messages.filter((m) => m.id !== messageId),
            })),
          };
        });
        return { ok: true };
      } catch (error) {
        return { ok: false, message: groupChatErrorText(error) };
      }
    },
    [groupId, queryClient],
  );

  const submitReport = useCallback(async (payload: ReportPayload): Promise<ReportSubmitResult> => {
    try {
      await sendReport(payload);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: groupChatErrorText(error) };
    }
  }, []);

  const olderStatus: 'idle' | 'loading' | 'failed' = query.isFetchingNextPage
    ? 'loading'
    : olderFailed
      ? 'failed'
      : 'idle';

  return {
    messages,
    isLoading: query.isPending,
    isError: query.isError && !query.data,
    errorText: query.isError ? groupChatErrorText(query.error) : '',
    refetch: () => void query.refetch(),
    hasOlder: Boolean(query.hasNextPage),
    olderStatus,
    reachedStart,
    lastOlderAddedCount,
    loadOlder,
    outbox: outbox.outbox,
    sendMessage: outbox.sendMessage,
    retryMessage: outbox.retryMessage,
    deleteOutboxMessage: outbox.deleteOutboxMessage,
    removeMessage,
    submitReport,
  };
}
