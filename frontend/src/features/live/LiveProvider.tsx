import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { AuthUser, ServerToClientEvents } from '@nexus/contracts';
import { AchievementToast } from './AchievementToast';
import { createLiveConnection, type LiveConnection, type LiveEventName } from './liveConnection';

export type ShowNotice = (notice: string | (() => void)) => void;

interface LiveContextValue {
  connection: LiveConnection;
  showNotice: ShowNotice;
}

const LiveContext = createContext<LiveContextValue | null>(null);

interface LiveProviderProps {
  currentUser: AuthUser | null;
  held: boolean;
  children: React.ReactNode;
}

export const LiveProvider: React.FC<LiveProviderProps> = ({ currentUser, held, children }) => {
  const [connection] = useState<LiveConnection>(() => createLiveConnection());
  const heldRef = useRef(held);
  heldRef.current = held;

  const heldQueueRef = useRef<Array<() => void>>([]);
  const shownAchievementsRef = useRef<Set<string>>(new Set());

  const showNotice = useCallback<ShowNotice>((notice) => {
    const display =
      typeof notice === 'string'
        ? () => {
            toast(notice);
          }
        : notice;
    if (heldRef.current) {
      heldQueueRef.current.push(display);
    } else {
      display();
    }
  }, []);

  const userId = currentUser?.id ?? null;

  // Manage live socket lifecycle per logged-in user; clear per-user state on change/logout.
  useEffect(() => {
    shownAchievementsRef.current.clear();
    heldQueueRef.current = [];
    if (!userId) {
      connection.stop();
      return;
    }
    connection.start();
    return () => {
      connection.stop();
    };
  }, [connection, userId]);

  // Flush held notices in order once Focus Mode stops holding (only while logged in).
  useEffect(() => {
    if (held || !userId) return;
    const queued = heldQueueRef.current.splice(0);
    for (const display of queued) {
      display();
    }
  }, [held, userId]);

  // Listen for achievement:unlocked on the live connection only.
  useEffect(() => {
    return connection.on('achievement:unlocked', (payload) => {
      if (shownAchievementsRef.current.has(payload.code)) return;
      shownAchievementsRef.current.add(payload.code);
      showNotice(() => {
        toast.custom(() => <AchievementToast achievement={payload} />, {
          duration: 6000,
          dismissible: false,
        });
      });
    });
  }, [connection, showNotice]);

  const value = useMemo<LiveContextValue>(
    () => ({ connection, showNotice }),
    [connection, showNotice],
  );

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
};

function useLiveContext(): LiveContextValue {
  const ctx = useContext(LiveContext);
  if (!ctx) {
    throw new Error('Live hooks must be used within a LiveProvider');
  }
  return ctx;
}

export function useLiveEvent<E extends LiveEventName>(
  event: E,
  handler: ServerToClientEvents[E],
): void {
  const { connection } = useLiveContext();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const listener = ((...args: Parameters<ServerToClientEvents[E]>) => {
      (handlerRef.current as (...a: Parameters<ServerToClientEvents[E]>) => void)(...args);
    }) as ServerToClientEvents[E];
    return connection.on(event, listener);
  }, [connection, event]);
}

export function useLiveReconnect(handler: () => void): void {
  const { connection } = useLiveContext();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    return connection.onReconnect(() => {
      handlerRef.current();
    });
  }, [connection]);
}

export function useNotice(): ShowNotice {
  return useLiveContext().showNotice;
}

export function useLiveConnection(): LiveConnection {
  return useLiveContext().connection;
}
