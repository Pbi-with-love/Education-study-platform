import { useCallback, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NotificationType } from '@nexus/contracts';
import { errorText } from '../../lib/errors';
import {
  NOTIFICATION_SETTINGS_QUERY_KEY,
  notificationSettingsQueryOptions,
  updateNotificationSettings,
} from '../../services/notificationService';

export function useNotificationSettings() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, isFetching, error, refetch } = useQuery(
    notificationSettingsQueryOptions,
  );

  const [pendingTypes, setPendingTypes] = useState<Set<NotificationType>>(() => new Set());
  const pendingRef = useRef<Set<NotificationType>>(new Set());
  const [saveError, setSaveError] = useState('');

  const toggle = useCallback(
    async (type: NotificationType, nextValue: boolean) => {
      if (pendingRef.current.has(type)) return;

      pendingRef.current.add(type);
      setPendingTypes((prev) => {
        const next = new Set(prev);
        next.add(type);
        return next;
      });
      setSaveError('');

      try {
        const res = await updateNotificationSettings({ [type]: nextValue });
        queryClient.setQueryData(NOTIFICATION_SETTINGS_QUERY_KEY, res);
      } catch (err) {
        setSaveError(errorText(err));
      } finally {
        pendingRef.current.delete(type);
        setPendingTypes((prev) => {
          const next = new Set(prev);
          next.delete(type);
          return next;
        });
      }
    },
    [queryClient],
  );

  return {
    settings: data?.settings,
    isLoading,
    isError,
    isFetching,
    error,
    pendingTypes,
    saveError,
    toggle,
    refetch,
  };
}
