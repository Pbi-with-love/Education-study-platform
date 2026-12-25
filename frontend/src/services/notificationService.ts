import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type {
  NotificationSettingsResponse,
  NotificationsResponse,
  NotificationType,
  ReadNotificationsResponse,
} from '@nexus/contracts';
import { http } from '../lib/http';

export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const;
export const NOTIFICATION_SETTINGS_QUERY_KEY = ['notifications', 'settings'] as const;

export function getNotifications(before?: string): Promise<NotificationsResponse> {
  const path = before
    ? `/api/notifications?before=${encodeURIComponent(before)}`
    : '/api/notifications';
  return http<NotificationsResponse>(path);
}

export function markNotificationsRead(
  payload: { ids: string[] } | { all: true },
): Promise<ReadNotificationsResponse> {
  return http<ReadNotificationsResponse>('/api/notifications/read', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getNotificationSettings(): Promise<NotificationSettingsResponse> {
  return http<NotificationSettingsResponse>('/api/notifications/settings');
}

export function updateNotificationSettings(
  patch: Partial<Record<NotificationType, boolean>>,
): Promise<NotificationSettingsResponse> {
  return http<NotificationSettingsResponse>('/api/notifications/settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export const notificationsInfiniteQueryOptions = infiniteQueryOptions({
  queryKey: NOTIFICATIONS_QUERY_KEY,
  queryFn: ({ pageParam }) => getNotifications(pageParam),
  initialPageParam: undefined as string | undefined,
  getNextPageParam: (lastPage) =>
    lastPage.hasMore && lastPage.notifications.length > 0
      ? lastPage.notifications[lastPage.notifications.length - 1].id
      : undefined,
});

export const notificationSettingsQueryOptions = queryOptions({
  queryKey: NOTIFICATION_SETTINGS_QUERY_KEY,
  queryFn: getNotificationSettings,
});
