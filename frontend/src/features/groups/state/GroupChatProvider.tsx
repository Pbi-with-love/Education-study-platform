import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import type { ErrorCode, GroupMessage } from '@nexus/contracts';
import type { HttpError } from '../../../lib/http';
import {
  groupMessagesQueryKey,
  sendGroupMessage,
  type GroupMessagesPage,
} from '../../../services/groupService';
import { invalidateNoteLists } from '../../../services/noteService';
import { insertSent } from '../../chat';
import { useLiveEvent, useLiveReconnect } from '../../live';
import { groupChatErrorText } from '../texts';

const SEND_TIMEOUT_MS = 10_000;
const UNCONFIRMED_TEXT = 'We could not confirm this message.';

export interface GroupOutboxItem {
  clientMessageId: string;
  body: string;
  mentionIds?: string[];
  state: 'sending' | 'failed';
  reason?: string;
  code?: ErrorCode;
}

interface GroupChatContextValue {
  outboxByGroup: Readonly<Record<string, readonly GroupOutboxItem[]>>;
  sendMessage: (groupId: string, body: string, mentionIds?: string[]) => boolean;
  retryMessage: (groupId: string, clientMessageId: string) => void;
  deleteOutboxMessage: (groupId: string, clientMessageId: string) => void;
  clearGroupOutbox: (groupId: string) => void;
}

const GroupChatContext = createContext<GroupChatContextValue | null>(null);

export async function mutateGroupMessagesCache(
  queryClient: QueryClient,
  groupId: string,
  updater: (
    prev: InfiniteData<GroupMessagesPage> | undefined,
  ) => InfiniteData<GroupMessagesPage> | undefined,
): Promise<void> {
  const queryKey = groupMessagesQueryKey(groupId);
  const fetching = queryClient.isFetching({ queryKey }) > 0;
  queryClient.setQueryData<InfiniteData<GroupMessagesPage>>(queryKey, updater);
  if (fetching) {
    await queryClient.cancelQueries({ queryKey });
    await queryClient.invalidateQueries({ queryKey });
  }
}

function appendMessageToCache(
  prev: InfiniteData<GroupMessagesPage> | undefined,
  message: GroupMessage,
): InfiniteData<GroupMessagesPage> | undefined {
  if (!prev || prev.pages.length === 0) return prev;
  for (const page of prev.pages) {
    if (page.messages.some((m) => m.id === message.id)) {
      return prev;
    }
  }
  const [newest, ...older] = prev.pages;
  const hasOlder = newest.hasMore || older.length > 0;
  const updatedNewest: GroupMessagesPage = {
    ...newest,
    messages: insertSent(newest.messages, message, hasOlder),
  };
  return {
    ...prev,
    pages: [updatedNewest, ...older],
  };
}

export function removeMessageFromCache(
  prev: InfiniteData<GroupMessagesPage> | undefined,
  messageId: string,
): InfiniteData<GroupMessagesPage> | undefined {
  if (!prev) return prev;
  let changed = false;
  const pages = prev.pages.map((page) => {
    const filtered = page.messages.filter((m) => m.id !== messageId);
    if (filtered.length !== page.messages.length) {
      changed = true;
      return { ...page, messages: filtered };
    }
    return page;
  });
  return changed ? { ...prev, pages } : prev;
}

interface InFlight {
  groupId: string;
  controller: AbortController;
  timer: ReturnType<typeof setTimeout>;
  timedOut: boolean;
}

export const GroupChatProvider: React.FC<{
  userId: string | null;
  children: React.ReactNode;
}> = ({ userId, children }) => {
  const queryClient = useQueryClient();
  const [outboxByGroup, setOutboxByGroup] = useState<Record<string, GroupOutboxItem[]>>({});
  const outboxRef = useRef<Record<string, GroupOutboxItem[]>>({});
  outboxRef.current = outboxByGroup;

  const sessionGenRef = useRef(0);
  const inFlightRef = useRef<Map<string, InFlight>>(new Map());

  const cancelInFlight = useCallback((clientMessageId: string) => {
    const entry = inFlightRef.current.get(clientMessageId);
    if (!entry) return;
    clearTimeout(entry.timer);
    entry.controller.abort();
    inFlightRef.current.delete(clientMessageId);
  }, []);

  const clearAll = useCallback(() => {
    sessionGenRef.current += 1;
    for (const entry of inFlightRef.current.values()) {
      clearTimeout(entry.timer);
      entry.controller.abort();
    }
    inFlightRef.current.clear();
    setOutboxByGroup({});
  }, []);

  // Drop outbox and cancel pending sends on logout or user change.
  useEffect(() => {
    clearAll();
  }, [userId, clearAll]);

  useEffect(() => clearAll, [clearAll]);

  const removeFromOutbox = useCallback((groupId: string, clientMessageId: string) => {
    setOutboxByGroup((prev) => {
      const list = prev[groupId];
      if (!list || !list.some((item) => item.clientMessageId === clientMessageId)) return prev;
      const nextList = list.filter((item) => item.clientMessageId !== clientMessageId);
      if (nextList.length === 0) {
        const next = { ...prev };
        delete next[groupId];
        return next;
      }
      return { ...prev, [groupId]: nextList };
    });
  }, []);

  const markFailed = useCallback(
    (groupId: string, clientMessageId: string, reason: string, code?: ErrorCode) => {
      setOutboxByGroup((prev) => {
        const list = prev[groupId];
        if (!list) return prev;
        let changed = false;
        const nextList = list.map((item) => {
          if (item.clientMessageId === clientMessageId && item.state === 'sending') {
            changed = true;
            return {
              ...item,
              state: 'failed' as const,
              reason,
              code,
            };
          }
          return item;
        });
        return changed ? { ...prev, [groupId]: nextList } : prev;
      });
    },
    [],
  );

  const clearGroupOutbox = useCallback((groupId: string) => {
    for (const [clientMessageId, entry] of inFlightRef.current.entries()) {
      if (entry.groupId !== groupId) continue;
      clearTimeout(entry.timer);
      entry.controller.abort();
      inFlightRef.current.delete(clientMessageId);
    }
    setOutboxByGroup((prev) => {
      if (!(groupId in prev)) return prev;
      const next = { ...prev };
      delete next[groupId];
      return next;
    });
  }, []);

  const dispatchSend = useCallback(
    (groupId: string, body: string, clientMessageId: string, mentionIds?: string[]) => {
      cancelInFlight(clientMessageId);
      const gen = sessionGenRef.current;
      const controller = new AbortController();
      const flight: InFlight = {
        groupId,
        controller,
        timedOut: false,
        timer: setTimeout(() => {
          if (sessionGenRef.current !== gen) return;
          flight.timedOut = true;
          controller.abort();
          inFlightRef.current.delete(clientMessageId);
          markFailed(groupId, clientMessageId, UNCONFIRMED_TEXT);
        }, SEND_TIMEOUT_MS),
      };
      inFlightRef.current.set(clientMessageId, flight);

      const payload = {
        body,
        clientMessageId,
        ...(mentionIds && mentionIds.length > 0 ? { mentionIds } : {}),
      };

      void sendGroupMessage(groupId, payload, controller.signal).then(
        (res) => {
          clearTimeout(flight.timer);
          if (inFlightRef.current.get(clientMessageId) === flight) {
            inFlightRef.current.delete(clientMessageId);
          }
          if (sessionGenRef.current !== gen) return;
          removeFromOutbox(groupId, clientMessageId);
          void mutateGroupMessagesCache(queryClient, groupId, (prev) =>
            appendMessageToCache(prev, res.message),
          );
        },
        (err: unknown) => {
          clearTimeout(flight.timer);
          if (inFlightRef.current.get(clientMessageId) === flight) {
            inFlightRef.current.delete(clientMessageId);
          }
          if (sessionGenRef.current !== gen || flight.timedOut || controller.signal.aborted) return;
          const httpErr = err as HttpError | null;
          const code = typeof httpErr?.code === 'string' ? (httpErr.code as ErrorCode) : undefined;
          if (code === 'GROUP_NOT_FOUND') {
            clearGroupOutbox(groupId);
            return;
          }
          markFailed(groupId, clientMessageId, groupChatErrorText(err), code);
        },
      );
    },
    [cancelInFlight, clearGroupOutbox, markFailed, queryClient, removeFromOutbox],
  );

  const sendMessage = useCallback(
    (groupId: string, body: string, mentionIds?: string[]): boolean => {
      const trimmed = body.trim();
      if (!trimmed || !userId) return false;
      const clientMessageId = crypto.randomUUID();
      const entry: GroupOutboxItem = {
        clientMessageId,
        body: trimmed,
        ...(mentionIds && mentionIds.length > 0 ? { mentionIds } : {}),
        state: 'sending',
      };
      setOutboxByGroup((prev) => ({
        ...prev,
        [groupId]: [...(prev[groupId] ?? []), entry],
      }));
      dispatchSend(groupId, trimmed, clientMessageId, entry.mentionIds);
      return true;
    },
    [dispatchSend, userId],
  );

  const retryMessage = useCallback(
    (groupId: string, clientMessageId: string) => {
      const list = outboxRef.current[groupId] ?? [];
      const item = list.find(
        (entry) =>
          entry.clientMessageId === clientMessageId &&
          entry.state === 'failed' &&
          entry.code !== 'MESSAGE_NOT_FOUND',
      );
      if (!item) return;
      setOutboxByGroup((prev) => {
        const curr = prev[groupId];
        if (!curr) return prev;
        return {
          ...prev,
          [groupId]: curr.map((entry) =>
            entry.clientMessageId === clientMessageId
              ? {
                  clientMessageId: entry.clientMessageId,
                  body: entry.body,
                  mentionIds: entry.mentionIds,
                  state: 'sending',
                }
              : entry,
          ),
        };
      });
      dispatchSend(groupId, item.body, clientMessageId, item.mentionIds);
    },
    [dispatchSend],
  );

  const deleteOutboxMessage = useCallback(
    (groupId: string, clientMessageId: string) => {
      cancelInFlight(clientMessageId);
      removeFromOutbox(groupId, clientMessageId);
    },
    [cancelInFlight, removeFromOutbox],
  );

  useLiveEvent('group:message', ({ groupId, message, clientMessageId }) => {
    if (clientMessageId) {
      cancelInFlight(clientMessageId);
      removeFromOutbox(groupId, clientMessageId);
    }
    void mutateGroupMessagesCache(queryClient, groupId, (prev) =>
      appendMessageToCache(prev, message),
    );
  });

  useLiveEvent('group:message:deleted', ({ groupId, messageId }) => {
    void mutateGroupMessagesCache(queryClient, groupId, (prev) =>
      removeMessageFromCache(prev, messageId),
    );
    invalidateNoteLists(queryClient);
  });

  useLiveReconnect(() => {
    void queryClient.invalidateQueries({
      predicate: (q) => q.queryKey[0] === 'groups' && q.queryKey[2] === 'messages',
    });
  });

  const value = useMemo<GroupChatContextValue>(
    () => ({
      outboxByGroup,
      sendMessage,
      retryMessage,
      deleteOutboxMessage,
      clearGroupOutbox,
    }),
    [outboxByGroup, sendMessage, retryMessage, deleteOutboxMessage, clearGroupOutbox],
  );

  return <GroupChatContext.Provider value={value}>{children}</GroupChatContext.Provider>;
};

const EMPTY_OUTBOX: readonly GroupOutboxItem[] = [];

export function useGroupOutbox(groupId: string) {
  const ctx = useContext(GroupChatContext);
  if (!ctx) {
    throw new Error('useGroupOutbox must be used within GroupChatProvider');
  }
  const { clearGroupOutbox: clearOutboxByGroup } = ctx;
  const clearGroupOutbox = useCallback(
    () => clearOutboxByGroup(groupId),
    [clearOutboxByGroup, groupId],
  );
  return {
    outbox: ctx.outboxByGroup[groupId] ?? EMPTY_OUTBOX,
    sendMessage: (body: string, mentionIds?: string[]) => ctx.sendMessage(groupId, body, mentionIds),
    retryMessage: (clientMessageId: string) => ctx.retryMessage(groupId, clientMessageId),
    deleteOutboxMessage: (clientMessageId: string) =>
      ctx.deleteOutboxMessage(groupId, clientMessageId),
    clearGroupOutbox,
  };
}
