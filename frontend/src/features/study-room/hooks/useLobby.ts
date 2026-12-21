import { useCallback, useEffect, useState } from 'react';
import { getLastSession, getRoomLobby } from '../../../services/roomService';
import type { AuthUser, LastSessionRoom, Room } from '../../../types/api';
import { initialCreateForm } from '../constants';
import type { CreateRoomFormState } from '../types';

export interface UseLobbyOptions {
  currentUser: AuthUser | null;
  onError?: (message: string) => void;
  active?: boolean;
}

export function useLobby({ currentUser, onError, active = true }: UseLobbyOptions) {
  const [lobby, setLobby] = useState<{ publicRooms: Room[]; history: Room[] }>({
    publicRooms: [],
    history: [],
  });
  const [lastSession, setLastSession] = useState<LastSessionRoom | null>(null);
  const [lurkModeRoomId, setLurkModeRoomId] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState<CreateRoomFormState>(initialCreateForm);
  const [isLobbyLoading, setIsLobbyLoading] = useState(false);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);

  const loadLobby = useCallback(async () => {
    setIsLobbyLoading(true);
    try {
      const [lobbyData, lastSessionData] = await Promise.allSettled([
        getRoomLobby(),
        getLastSession(),
      ]);

      if (lobbyData.status === 'fulfilled') {
        setLobby({
          publicRooms: lobbyData.value.publicRooms || [],
          history: lobbyData.value.history || [],
        });
      }
      if (lastSessionData.status === 'fulfilled') {
        setLastSession(lastSessionData.value.room ?? null);
      }
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : 'Unable to load room lobby.';
      onError?.(message);
    } finally {
      setIsLobbyLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    if (currentUser && active) {
      void loadLobby();
    }
  }, [currentUser, active, loadLobby]);

  return {
    lobby,
    lastSession,
    lurkModeRoomId,
    setLurkModeRoomId,
    createForm,
    setCreateForm,
    isLobbyLoading,
    isCreatingRoom,
    setIsCreatingRoom,
    loadLobby,
  };
}
