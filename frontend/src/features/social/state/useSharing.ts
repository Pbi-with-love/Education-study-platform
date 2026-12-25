import { useCallback, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ActivityKind, BuddiesResponse, RankingResponse } from '@nexus/contracts';
import { errorText } from '../../../lib/errors';
import {
  buddiesQueryOptions,
  invalidateSocial,
  rankingQueryOptions,
  sharingQueryOptions,
  SOCIAL_BUDDIES_QUERY_KEY,
  SOCIAL_QUERY_KEY,
  SOCIAL_RANKING_QUERY_KEY,
  SOCIAL_SHARING_QUERY_KEY,
  updateBuddies,
  updateRanking,
  updateSharing,
} from '../../../services/socialService';

export type SharingKey = ActivityKind | 'buddies' | 'ranking';

function toLoadMessage(error: unknown): string {
  const text = errorText(error);
  // LoadFailed already renders "Could not load this." as its heading; keep the detail distinct.
  return /Could not load this|Something went wrong/i.test(text)
    ? 'Please try again in a moment.'
    : text;
}

/** State and toggles for the settings in "What I share". */
export function useSharing() {
  const queryClient = useQueryClient();
  const sharingQuery = useQuery(sharingQueryOptions);
  const buddiesQuery = useQuery(buddiesQueryOptions);
  const rankingQuery = useQuery(rankingQueryOptions);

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
        if (key === 'ranking') {
          const { on } = await updateRanking(nextValue);
          await queryClient.cancelQueries({ queryKey: SOCIAL_RANKING_QUERY_KEY, exact: true });
          queryClient.setQueryData<RankingResponse>(SOCIAL_RANKING_QUERY_KEY, (prev) =>
            prev ? { ...prev, ranking: { ...prev.ranking, on, me: null, top: [] } } : prev,
          );
        } else if (key === 'buddies') {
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
        setSaveError(key === 'ranking' ? 'Could not save this. Please try again.' : errorText(err));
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
  const rankingOn = rankingQuery.data?.ranking.on;

  // Each response loads independently, and an existing switch can still be turned off after a failed reload.
  const sharingFailed = sharingQuery.isError && sharing === undefined;
  const buddiesFailed = buddiesQuery.isError && buddiesOn === undefined;
  const rankingFailed = rankingQuery.isError && rankingOn === undefined;

  return {
    sharing,
    buddiesOn,
    rankingOn,
    sharingLoad: {
      failed: sharingFailed,
      isFetching: sharingQuery.isFetching,
      message: sharingFailed ? toLoadMessage(sharingQuery.error) : '',
      retry: () => void sharingQuery.refetch(),
    },
    buddiesLoad: {
      failed: buddiesFailed,
      isFetching: buddiesQuery.isFetching,
      message: buddiesFailed ? toLoadMessage(buddiesQuery.error) : '',
      retry: () => void buddiesQuery.refetch(),
    },
    rankingLoad: {
      failed: rankingFailed,
      isFetching: rankingQuery.isFetching,
      message: rankingFailed ? 'Please try again in a moment.' : '',
      retry: () => void rankingQuery.refetch(),
    },
    pendingKeys,
    saveError,
    toggle,
  };
}
