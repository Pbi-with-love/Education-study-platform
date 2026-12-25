import { useCallback, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActivityKind, BuddiesResponse } from '@nexus/contracts';
import { errorText } from '../../../lib/errors';
import {
  buddiesQueryOptions,
  invalidateSocial,
  sharingQueryOptions,
  SOCIAL_BUDDIES_QUERY_KEY,
  SOCIAL_QUERY_KEY,
  SOCIAL_SHARING_QUERY_KEY,
  updateBuddies,
  updateSharing,
} from '../../../services/socialService';

export type SharingKey = ActivityKind | 'buddies';

function toLoadMessage(error: unknown): string {
  const text = errorText(error);
  // LoadFailed already renders "Could not load this." as its heading; keep the detail distinct.
  return /Could not load this|Something went wrong/i.test(text)
    ? 'Please try again in a moment.'
    : text;
}

/** State and toggles for the "What I share" and "Suggest me to others" switches. */
export function useSharing() {
  const queryClient = useQueryClient();
  const sharingQuery = useQuery(sharingQueryOptions);
  const buddiesQuery = useQuery(buddiesQueryOptions);

  const [pendingKeys, setPendingKeys] = useState<Set<SharingKey>>(() => new Set());
  const inFlightRef = useRef<Set<SharingKey>>(new Set());
  const [saveError, setSaveError] = useState('');

  const toggle = useCallback(
    async (key: SharingKey, nextValue: boolean) => {
      if (inFlightRef.current.has(key)) return;

      inFlightRef.current.add(key);
      setPendingKeys((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      setSaveError('');

      try {
        if (key === 'buddies') {
          const res = await updateBuddies(nextValue);
          await queryClient.cancelQueries({ queryKey: SOCIAL_QUERY_KEY });
          queryClient.setQueryData<BuddiesResponse>(SOCIAL_BUDDIES_QUERY_KEY, (prev) =>
            prev ? { ...prev, buddies: { ...prev.buddies, on: res.on } } : prev,
          );
        } else {
          const res = await updateSharing({ [key]: nextValue });
          await queryClient.cancelQueries({ queryKey: SOCIAL_QUERY_KEY });
          queryClient.setQueryData(SOCIAL_SHARING_QUERY_KEY, res);
        }
      } catch (err) {
        setSaveError(errorText(err));
      } finally {
        // Also after a failure: the server may have saved it and lost only the answer.
        void invalidateSocial(queryClient);
        inFlightRef.current.delete(key);
        setPendingKeys((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
      }
    },
    [queryClient],
  );

  const sharing = sharingQuery.data?.sharing;
  const buddiesOn = buddiesQuery.data?.buddies.on;

  const sharingFailed = sharingQuery.isError && sharing === undefined;
  const buddiesFailed = buddiesQuery.isError && buddiesOn === undefined;
  const isError = sharingFailed || buddiesFailed;
  const isReady = sharing !== undefined && buddiesOn !== undefined;
  const loadError = sharingFailed ? sharingQuery.error : buddiesQuery.error;

  const refetch = useCallback(async () => {
    await Promise.all([
      sharingFailed ? sharingQuery.refetch() : Promise.resolve(),
      buddiesFailed ? buddiesQuery.refetch() : Promise.resolve(),
    ]);
  }, [buddiesFailed, buddiesQuery, sharingFailed, sharingQuery]);

  return {
    sharing,
    buddiesOn,
    isReady,
    isError,
    isFetching: sharingQuery.isFetching || buddiesQuery.isFetching,
    loadErrorMessage: isError ? toLoadMessage(loadError) : '',
    pendingKeys,
    saveError,
    toggle,
    refetch,
  };
}
