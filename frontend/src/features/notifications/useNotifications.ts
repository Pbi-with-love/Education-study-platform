import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { Notification, NotificationsResponse } from '@nexus/contracts';
import { useLiveEvent, useLiveReconnect } from '../live';
import {
  NOTIFICATIONS_QUERY_KEY,
  markNotificationsRead,
  notificationsInfiniteQueryOptions,
} from '../../services/notificationService';

const MAX_READ_BATCH = 100;

export interface UseNotificationsOptions {
  open: boolean;
  onLiveNotification?: (notification: Notification) => void;
}

export function useNotifications({ open, onLiveNotification }: UseNotificationsOptions) {
  const queryClient = useQueryClient();
  const {
    data,
    isLoading,
    isError,
    isFetching,
    isFetchingNextPage,
    hasNextPage,
    refetch,
    fetchNextPage,
  } = useInfiniteQuery(notificationsInfiniteQueryOptions);

  const openRef = useRef(open);
  openRef.current = open;

  const onLiveRef = useRef(onLiveNotification);
  onLiveRef.current = onLiveNotification;

  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(() => new Set());
  const [liveUnread, setLiveUnread] = useState<number | undefined>(undefined);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const markingIdsRef = useRef<Set<string>>(new Set());
  const inFlightReadsRef = useRef<Set<Promise<void>>>(new Set());
  const loadingMoreRef = useRef(false);
  const bufferedLiveNewRef = useRef<Array<{ notification: Notification; unread: number }>>([]);
  const bufferedReadResultsRef = useRef<Array<{ ids: Set<string> | 'all'; unread: number }>>([]);
  const bufferedLiveReadRef = useRef<number | null>(null);

  const applyReadToCache = useCallback(
    (idsToMark: Set<string> | 'all', nextUnread: number) => {
      setLiveUnread(nextUnread);
      if (loadingMoreRef.current) {
        bufferedReadResultsRef.current.push({ ids: idsToMark, unread: nextUnread });
      }
      queryClient.setQueryData<InfiniteData<NotificationsResponse>>(
        NOTIFICATIONS_QUERY_KEY,
        (old) => {
          if (!old || old.pages.length === 0) return old;
          return {
            ...old,
            pages: old.pages.map((page, index) => ({
              ...page,
              unread: index === 0 ? nextUnread : page.unread,
              notifications: page.notifications.map((item) =>
                idsToMark === 'all' || idsToMark.has(item.id)
                  ? item.isRead
                    ? item
                    : { ...item, isRead: true }
                  : item,
              ),
            })),
          };
        },
      );
    },
    [queryClient],
  );

  const applyNewToCache = useCallback(
    (notification: Notification, nextUnread: number) => {
      queryClient.setQueryData<InfiniteData<NotificationsResponse>>(
        NOTIFICATIONS_QUERY_KEY,
        (old) => {
          if (!old || old.pages.length === 0) return old;
          if (old.pages.some((p) => p.notifications.some((item) => item.id === notification.id))) {
            return old;
          }
          const [firstPage, ...restPages] = old.pages;
          return {
            ...old,
            pages: [
              {
                ...firstPage,
                unread: nextUnread,
                notifications: [notification, ...firstPage.notifications],
              },
              ...restPages,
            ],
          };
        },
      );
    },
    [queryClient],
  );

  const applyLiveReadToCache = useCallback(
    (nextUnread: number) => {
      queryClient.setQueryData<InfiniteData<NotificationsResponse>>(
        NOTIFICATIONS_QUERY_KEY,
        (old) => {
          if (!old || old.pages.length === 0) return old;
          return {
            ...old,
            pages: old.pages.map((page, index) => ({
              ...page,
              unread: index === 0 ? nextUnread : page.unread,
              notifications:
                nextUnread === 0
                  ? page.notifications.map((item) =>
                      item.isRead ? item : { ...item, isRead: true },
                    )
                  : page.notifications,
            })),
          };
        },
      );
    },
    [queryClient],
  );

  const markIdsRead = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return Promise.resolve();
      const run = (async () => {
        for (let i = 0; i < ids.length; i += MAX_READ_BATCH) {
          const chunk = ids.slice(i, i + MAX_READ_BATCH);
          try {
            const res = await markNotificationsRead({ ids: chunk });
            applyReadToCache(new Set(chunk), res.unread);
          } catch {
            for (const id of chunk) {
              markingIdsRef.current.delete(id);
            }
          }
        }
      })();
      inFlightReadsRef.current.add(run);
      void run.finally(() => {
        inFlightReadsRef.current.delete(run);
      });
      return run;
    },
    [applyReadToCache],
  );

  const notifications = useMemo(
    () => data?.pages.flatMap((page) => page.notifications) ?? [],
    [data],
  );

  useEffect(() => {
    if (!open) {
      setHighlightedIds((prev) => (prev.size > 0 ? new Set() : prev));
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const unreadIds = notifications
      .filter((n) => !n.isRead && !markingIdsRef.current.has(n.id))
      .map((n) => n.id);
    if (unreadIds.length === 0) return;

    for (const id of unreadIds) {
      markingIdsRef.current.add(id);
    }
    setHighlightedIds((prev) => {
      const next = new Set(prev);
      for (const id of unreadIds) {
        next.add(id);
      }
      return next;
    });
    void markIdsRead(unreadIds);
  }, [open, notifications, markIdsRead]);

  useLiveEvent('notification:new', ({ notification, unread: nextUnread }) => {
    const existing = queryClient.getQueryData<InfiniteData<NotificationsResponse>>(
      NOTIFICATIONS_QUERY_KEY,
    );
    if (
      existing?.pages.some((page) => page.notifications.some((item) => item.id === notification.id))
    ) {
      return;
    }

    setLiveUnread(nextUnread);
    if (loadingMoreRef.current) {
      bufferedLiveNewRef.current.push({ notification, unread: nextUnread });
    }

    if (existing && existing.pages.length > 0) {
      applyNewToCache(notification, nextUnread);
    }

    if (openRef.current && !notification.isRead && !markingIdsRef.current.has(notification.id)) {
      markingIdsRef.current.add(notification.id);
      setHighlightedIds((prev) => {
        const next = new Set(prev);
        next.add(notification.id);
        return next;
      });
      void markIdsRead([notification.id]);
    }

    if (notification.type === 'note_public_asked') {
      void queryClient.invalidateQueries({ queryKey: ['notes', 'about-me'] });
    }

    onLiveRef.current?.(notification);
  });

  useLiveEvent('notification:read', ({ unread: nextUnread }) => {
    setLiveUnread(nextUnread);
    if (loadingMoreRef.current) {
      bufferedLiveReadRef.current = nextUnread;
    }
    applyLiveReadToCache(nextUnread);
  });

  useLiveReconnect(() => {
    void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
  });

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || isFetchingNextPage) return;
    loadingMoreRef.current = true;
    setIsLoadingMore(true);
    try {
      while (inFlightReadsRef.current.size > 0) {
        await Promise.all([...inFlightReadsRef.current]);
      }
      bufferedLiveNewRef.current = [];
      bufferedReadResultsRef.current = [];
      bufferedLiveReadRef.current = null;

      await fetchNextPage();

      const liveEntries = bufferedLiveNewRef.current;
      const readResults = bufferedReadResultsRef.current;
      const liveRead = bufferedLiveReadRef.current;
      bufferedLiveNewRef.current = [];
      bufferedReadResultsRef.current = [];
      bufferedLiveReadRef.current = null;

      for (const entry of liveEntries) {
        applyNewToCache(entry.notification, entry.unread);
      }
      for (const res of readResults) {
        applyReadToCache(res.ids, res.unread);
      }
      if (liveRead !== null) {
        applyLiveReadToCache(liveRead);
      }
    } finally {
      loadingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [applyLiveReadToCache, applyNewToCache, applyReadToCache, fetchNextPage, isFetchingNextPage]);

  const markAllAsRead = useCallback(async () => {
    if (isMarkingAll) return;
    setIsMarkingAll(true);
    try {
      const res = await markNotificationsRead({ all: true });
      applyReadToCache('all', res.unread);
    } catch {
      // Leave unread state as-is on failure so user can retry.
    } finally {
      setIsMarkingAll(false);
    }
  }, [applyReadToCache, isMarkingAll]);

  const isNotificationRead = useCallback(
    (id: string): boolean => {
      if (markingIdsRef.current.has(id)) return true;
      const current = queryClient.getQueryData<InfiniteData<NotificationsResponse>>(
        NOTIFICATIONS_QUERY_KEY,
      );
      if (!current || current.pages.length === 0) return false;
      if (current.pages[0].unread === 0) return true;
      for (const page of current.pages) {
        const found = page.notifications.find((item) => item.id === id);
        if (found) return found.isRead;
      }
      return false;
    },
    [queryClient],
  );

  const unread = data?.pages[0]?.unread ?? liveUnread;
  const loadedUnreadCount = notifications.reduce((count, n) => (n.isRead ? count : count + 1), 0);
  const hasUnreadBeyondLoaded =
    typeof unread === 'number' &&
    (unread > loadedUnreadCount || (unread > 0 && loadedUnreadCount > MAX_READ_BATCH));

  return {
    notifications,
    unread,
    hasUnreadBeyondLoaded,
    highlightedIds,
    isLoading,
    isError,
    isFetching,
    isFetchingNextPage: isFetchingNextPage || isLoadingMore,
    hasNextPage: Boolean(hasNextPage),
    isMarkingAll,
    isNotificationRead,
    refetch,
    fetchNextPage: loadMore,
    markAllAsRead,
  };
}
