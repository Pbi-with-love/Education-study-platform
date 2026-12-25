import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { Notification, NotificationsResponse } from '@nexus/contracts';
import { useLiveEvent, useLiveReconnect } from '../live';
import {
  NOTIFICATIONS_QUERY_KEY,
  markNotificationsRead,
  notificationsInfiniteQueryOptions,
} from '../../services/notificationService';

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
  const markingIdsRef = useRef<Set<string>>(new Set());

  const applyReadToCache = useCallback(
    (idsToMark: Set<string> | 'all', nextUnread: number) => {
      setLiveUnread(nextUnread);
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

  const markIdsRead = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      try {
        const res = await markNotificationsRead({ ids });
        applyReadToCache(idSet, res.unread);
      } catch {
        for (const id of ids) {
          markingIdsRef.current.delete(id);
        }
      }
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

    if (existing && existing.pages.length > 0) {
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
                ? page.notifications.map((item) => (item.isRead ? item : { ...item, isRead: true }))
                : page.notifications,
          })),
        };
      },
    );
  });

  useLiveReconnect(() => {
    void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
  });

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

  const unread = data?.pages[0]?.unread ?? liveUnread;
  const loadedUnreadCount = notifications.reduce((count, n) => (n.isRead ? count : count + 1), 0);
  const hasUnreadBeyondLoaded = typeof unread === 'number' && unread > loadedUnreadCount;

  return {
    notifications,
    unread,
    hasUnreadBeyondLoaded,
    highlightedIds,
    isLoading,
    isError,
    isFetching,
    isFetchingNextPage,
    hasNextPage: Boolean(hasNextPage),
    isMarkingAll,
    refetch,
    fetchNextPage,
    markAllAsRead,
  };
}
