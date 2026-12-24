import { useCallback, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AuthUser } from '@nexus/contracts';
import { lastSessionQueryOptions, roomLobbyQueryOptions } from '../../../services/queries';
import { getTopics } from '../../../services/topicService';
import { initialCreateForm } from '../constants';
import type { CreateRoomFormState } from '../types';

interface UseLobbyOptions {
  currentUser: AuthUser | null;
  onError?: (message: string) => void;
  active?: boolean;
}

export function useLobby({ currentUser, onError: _onError, active = true }: UseLobbyOptions) {
  const [createForm, setCreateForm] = useState<CreateRoomFormState>(initialCreateForm);
  const [isManualLoading, setIsManualLoading] = useState(false);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);

  const enabled = Boolean(currentUser) && active;

  const lobbyQuery = useQuery({
    ...roomLobbyQueryOptions,
    enabled,
  });

  const lastSessionQuery = useQuery({
    ...lastSessionQueryOptions,
    enabled,
  });
  const topicsQuery = useQuery({
    queryKey: ['topics', 'all'],
    queryFn: getTopics,
    enabled,
  });

  const refetchLobby = lobbyQuery.refetch;
  const refetchLastSession = lastSessionQuery.refetch;

  const loadLobby = useCallback(async () => {
    setIsManualLoading(true);
    try {
      await Promise.allSettled([refetchLobby(), refetchLastSession()]);
    } finally {
      setIsManualLoading(false);
    }
  }, [refetchLobby, refetchLastSession]);

  const lobby = useMemo(
    () => ({
      publicRooms: lobbyQuery.data?.publicRooms || [],
      history: lobbyQuery.data?.history || [],
    }),
    [lobbyQuery.data],
  );

  const lastSession = lastSessionQuery.data?.room ?? null;
  const isLobbyLoading = lobbyQuery.isLoading || lastSessionQuery.isLoading || isManualLoading;

  return {
    lobby,
    lastSession,
    createForm,
    setCreateForm,
    topics: topicsQuery.data?.topics.map((topic) => topic.name) ?? [],
    isLobbyLoading,
    isCreatingRoom,
    setIsCreatingRoom,
    loadLobby,
  };
}
