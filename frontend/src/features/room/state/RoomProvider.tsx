import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type {
  AuthUser,
  ParticipantStatus,
  PomodoroCycleType,
  ReactionType,
  Room,
  RoomPhase,
} from '@nexus/contracts';
import { getAccessToken, refreshSession } from '../../../lib/http';
import { disconnectSocket, getSocket, type TypedSocket } from '../../../lib/socket';
import { joinRoom, leaveRoom } from '../../../services/roomService';
import { AchievementToast } from '../components/AchievementToast';
import { useLocalMedia } from '../media/useLocalMedia';
import { useWebRtc } from '../media/useWebRtc';
import type { RoomParticipant } from '../types';
import { ROOM_MESSAGES } from './messages';
import { createRoomConnection, type RoomConnection } from './roomConnection';
import {
  formatCountdown,
  initialRoomState,
  roomReducer,
  selectCanControl,
  selectConnectedCount,
  selectIsHost,
  selectMe,
  selectOthers,
  selectVisibleCount,
  type ConnectionState,
  type RoomMessage,
} from './roomReducer';

export interface RoomContextValue {
  room: Room | null;
  sessionId: string | null;
  connection: ConnectionState;
  isLurking: boolean;
  phase: RoomPhase;
  timer: ReturnType<typeof initialTimerType>;
  formattedPomodoroTime: string;
  participants: RoomParticipant[];
  visibleCount: number;
  connectedCount: number;
  messages: RoomMessage[];
  myStatus: ParticipantStatus;
  isHost: boolean;
  canControl: boolean;
  statusText: string;
  errorMessage: string;
  setErrorMessage: (message: string) => void;
  isJoiningRoom: string | null;
  isClosingRoom: boolean;
  isMicOn: boolean;
  isCameraOn: boolean;
  hasLocalStream: boolean;
  bindLocalVideo: (el: HTMLVideoElement | null) => void;
  toggleMic: () => void;
  toggleCamera: () => void;
  enterRoom: (targetRoomId: string, lurk?: boolean) => Promise<void>;
  cancelPendingJoin: () => void;
  leaveCurrentRoom: () => Promise<void>;
  sendMessage: (body: string) => Promise<boolean>;
  toggleReaction: (messageId: string, reaction: ReactionType) => Promise<void>;
  setPhase: (phase: RoomPhase) => Promise<void>;
  setStatus: (status: ParticipantStatus) => Promise<void>;
  startPomodoro: (cycleType: PomodoroCycleType, durationMinutes: number) => Promise<void>;
  togglePomodoro: () => Promise<void>;
  cancelPomodoro: () => Promise<void>;
  closeRoom: () => Promise<void>;
}

function initialTimerType() {
  return initialRoomState.timer;
}

const RoomContext = createContext<RoomContextValue | null>(null);

export interface RoomProviderProps {
  currentUser: AuthUser | null;
  onSessionLost?: (roomId: string, message: string) => void;
  children: React.ReactNode;
}

function isOnRoomsPath(): boolean {
  if (typeof window === 'undefined') return true;
  const p = window.location.pathname;
  return p === '/rooms' || p.startsWith('/rooms/');
}

export const RoomProvider: React.FC<RoomProviderProps> = ({
  currentUser,
  onSessionLost,
  children,
}) => {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(roomReducer, initialRoomState);
  const [errorMessage, setErrorMessage] = useState('');
  const [isJoiningRoom, setIsJoiningRoom] = useState<string | null>(null);
  const [isClosingRoom, setIsClosingRoom] = useState(false);
  const [activeSocket, setActiveSocket] = useState<TypedSocket | null>(null);
  const [streamsBySocketId, setStreamsBySocketId] = useState<Record<string, MediaStream>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const stateRef = useRef(state);
  stateRef.current = state;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const onSessionLostRef = useRef(onSessionLost);
  onSessionLostRef.current = onSessionLost;

  const connectionRef = useRef<RoomConnection | null>(null);
  const joinAttemptIdRef = useRef(0);
  const prevUserIdRef = useRef<string | null>(currentUser?.id ?? null);

  const localMedia = useLocalMedia({
    onError: setErrorMessage,
    onMediaChange: ({ isMicOn, isCameraOn }) => {
      const conn = connectionRef.current;
      const roomId = stateRef.current.room?.id;
      if (conn?.isLive() && roomId && !stateRef.current.isLurking) {
        void conn.send('participant:media', { roomId, isMicOn, isCameraOn });
      }
    },
  });

  const handleRemoteStream = useCallback((socketId: string, stream: MediaStream) => {
    setStreamsBySocketId((prev) => ({ ...prev, [socketId]: stream }));
  }, []);

  const handlePeerDisconnected = useCallback((socketId: string) => {
    setStreamsBySocketId((prev) => {
      if (!(socketId in prev)) return prev;
      const next = { ...prev };
      delete next[socketId];
      return next;
    });
  }, []);

  const others = useMemo(() => selectOthers(state), [state]);
  const me = useMemo(() => selectMe(state), [state]);
  const isHost = useMemo(() => selectIsHost(state), [state]);
  const canControl = useMemo(() => selectCanControl(state), [state]);
  const visibleCount = useMemo(() => selectVisibleCount(state), [state]);
  const connectedCount = useMemo(() => selectConnectedCount(state), [state]);
  const myStatus: ParticipantStatus = me?.status ?? 'reading';

  const webRtc = useWebRtc({
    socket: activeSocket,
    roomId: state.room?.id ?? null,
    localStreamRef: localMedia.localStreamRef,
    onRemoteStream: handleRemoteStream,
    onPeerDisconnected: handlePeerDisconnected,
    participants: others,
    myUserId: currentUser?.id ?? null,
    isLive: state.connection === 'live',
  });

  const webRtcRef = useRef(webRtc);
  webRtcRef.current = webRtc;
  const localMediaRef = useRef(localMedia);
  localMediaRef.current = localMedia;

  // Countdown tick while running
  useEffect(() => {
    if (!state.timer || state.timer.status !== 'running') return;
    setNowMs(Date.now());
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [state.timer]);

  const cleanupStay = useCallback(() => {
    if (connectionRef.current) {
      connectionRef.current.stop();
      connectionRef.current = null;
    }
    setActiveSocket(null);
    webRtcRef.current.teardownPeers();
    localMediaRef.current.stopLocalStream();
    setStreamsBySocketId({});
    setIsClosingRoom(false);
  }, []);

  // End stay when currentUser changes or logs out
  useEffect(() => {
    const nextId = currentUser?.id ?? null;
    if (prevUserIdRef.current !== nextId) {
      prevUserIdRef.current = nextId;
      joinAttemptIdRef.current += 1;
      setIsJoiningRoom(null);
      cleanupStay();
      dispatch({ type: 'STAY_ENDED' });
    }
  }, [cleanupStay, currentUser?.id]);

  // Unmount cleanup
  useEffect(() => {
    return () => {
      joinAttemptIdRef.current += 1;
      cleanupStay();
    };
  }, [cleanupStay]);

  const cancelPendingJoin = useCallback(() => {
    joinAttemptIdRef.current += 1;
    setIsJoiningRoom(null);
  }, []);

  const enterRoom = useCallback(
    async (targetRoomId: string, lurk = false): Promise<void> => {
      const user = currentUserRef.current;
      if (!user) return;

      const myJoinId = ++joinAttemptIdRef.current;
      setIsJoiningRoom(targetRoomId);
      setErrorMessage('');

      try {
        const data = await joinRoom(targetRoomId);

        if (joinAttemptIdRef.current !== myJoinId || currentUserRef.current?.id !== user.id) {
          if (!lurk && data.sessionId) {
            void leaveRoom(data.room.id, data.sessionId).catch(() => {});
          }
          return;
        }

        cleanupStay();

        const media = lurk
          ? { stream: null, isMicOn: false, isCameraOn: false }
          : await localMediaRef.current.prepareLocalMedia(
              () => joinAttemptIdRef.current !== myJoinId || currentUserRef.current?.id !== user.id,
            );

        if (joinAttemptIdRef.current !== myJoinId || currentUserRef.current?.id !== user.id) {
          media.stream?.getTracks().forEach((t) => t.stop());
          if (!lurk && data.sessionId) {
            void leaveRoom(data.room.id, data.sessionId).catch(() => {});
          }
          return;
        }

        localMediaRef.current.mediaStateRef.current = {
          isMicOn: media.isMicOn,
          isCameraOn: media.isCameraOn,
        };

        dispatch({
          type: 'STAY_START',
          room: data.room,
          sessionId: data.sessionId,
          myUserId: user.id,
          isLurking: lurk,
          initialMessages: data.messages || [],
        });

        const stayRoomId = data.room.id;
        let staySessionId = data.sessionId;

        const conn = createRoomConnection({
          getSocket: () => getSocket({ connect: false }),
          refreshSession,
          getAccessToken,
          onDispatch: (action) => {
            if (action.type === 'SNAPSHOT_APPLIED' && action.snapshot.sessionId) {
              staySessionId = action.snapshot.sessionId;
            }
            dispatch(action);
          },
          onEnded: (reason) => {
            connectionRef.current = null;
            setActiveSocket(null);
            webRtcRef.current.teardownPeers();
            localMediaRef.current.stopLocalStream();
            disconnectSocket();
            setStreamsBySocketId({});
            setIsClosingRoom(false);

            void queryClient.invalidateQueries({ queryKey: ['rooms'] });
            void queryClient.invalidateQueries({ queryKey: ['me'] });

            if (reason.kind === 'auth_lost') {
              dispatch({ type: 'STAY_ENDED' });
              onSessionLostRef.current?.(stayRoomId, reason.message);
              return;
            }

            if (reason.kind === 'lobby') {
              dispatch({ type: 'STAY_ENDED', statusText: reason.message });
              if (!isOnRoomsPath()) {
                toast(reason.message);
              }
            }
          },
          onToast: (message) => {
            toast(message);
          },
          onSnapshotApplied: (snapshot) => {
            const targets = snapshot.participants
              .filter((p) => p.userId !== user.id && p.connected && p.socketId)
              .map((p) => p.socketId as string);
            void webRtcRef.current.rebuildForSnapshot(targets);
          },
          getJoinParams: () => {
            const s = stateRef.current;
            const selfEntry = selectMe(s);
            return {
              roomId: stayRoomId,
              sessionId: s.sessionId ?? staySessionId,
              lurk,
              mediaState: { ...localMediaRef.current.mediaStateRef.current },
              status: selfEntry?.status ?? 'reading',
            };
          },
        });

        connectionRef.current = conn;
        conn.start();
        setActiveSocket(conn.getActiveSocket());

        if (data.unlockedAchievement) {
          const unlocked = data.unlockedAchievement;
          toast.custom(() => <AchievementToast achievement={unlocked} />, {
            duration: 6000,
            dismissible: false,
          });
        }

        void queryClient.invalidateQueries({ queryKey: ['me'] });
      } catch (error) {
        if (joinAttemptIdRef.current === myJoinId) {
          setErrorMessage(
            error instanceof Error && error.message ? error.message : 'Unable to join room.',
          );
        }
      } finally {
        if (joinAttemptIdRef.current === myJoinId) {
          setIsJoiningRoom(null);
        }
      }
    },
    [cleanupStay, queryClient],
  );

  const leaveCurrentRoom = useCallback(async (): Promise<void> => {
    joinAttemptIdRef.current += 1;
    setIsJoiningRoom(null);

    const activeRoomId = stateRef.current.room?.id ?? null;
    const activeSessionId = stateRef.current.sessionId;
    const wasLurking = stateRef.current.isLurking;
    const conn = connectionRef.current;
    const sock = conn?.getActiveSocket();

    if (conn?.isLive() && sock && activeRoomId) {
      sock.emit('room:leave', { roomId: activeRoomId, sessionId: activeSessionId });
    }

    if (activeRoomId && activeSessionId && !wasLurking && conn?.isLive()) {
      try {
        await leaveRoom(activeRoomId, activeSessionId);
      } catch {
        // ignore leave error on teardown
      }
    } else if (activeRoomId && activeSessionId && !wasLurking) {
      void leaveRoom(activeRoomId, activeSessionId).catch(() => {});
    }

    cleanupStay();
    void queryClient.invalidateQueries({ queryKey: ['rooms'] });
    void queryClient.invalidateQueries({ queryKey: ['me'] });
    dispatch({ type: 'STAY_ENDED', statusText: ROOM_MESSAGES.LEFT_ROOM });
  }, [cleanupStay, queryClient]);

  const sendMessage = useCallback(async (body: string): Promise<boolean> => {
    const trimmed = body.trim();
    const s = stateRef.current;
    if (!trimmed || !s.room || !s.sessionId || !connectionRef.current) return false;
    const res = await connectionRef.current.send('chat:send', {
      roomId: s.room.id,
      sessionId: s.sessionId,
      body: trimmed,
    });
    return res.ok;
  }, []);

  const toggleReaction = useCallback(async (messageId: string, reaction: ReactionType) => {
    const s = stateRef.current;
    const userId = currentUserRef.current?.id;
    if (!s.room || !userId || !connectionRef.current) return;
    const msg = s.messages.find((m) => m.id === messageId);
    const hasMine = msg?.reactions.some((r) => r.reaction === reaction && r.userId === userId);
    await connectionRef.current.send(hasMine ? 'reaction:remove' : 'reaction:send', {
      roomId: s.room.id,
      messageId,
      reaction,
    });
  }, []);

  const setPhase = useCallback(async (phase: RoomPhase) => {
    const s = stateRef.current;
    if (!s.room || !connectionRef.current) return;
    await connectionRef.current.send('room:phase:set', { roomId: s.room.id, phase });
  }, []);

  const setStatus = useCallback(async (status: ParticipantStatus) => {
    const s = stateRef.current;
    if (!s.room || !connectionRef.current) return;
    await connectionRef.current.send('participant:status', { roomId: s.room.id, status });
  }, []);

  const startPomodoro = useCallback(
    async (cycleType: PomodoroCycleType, durationMinutes: number) => {
      const s = stateRef.current;
      if (!s.room || !connectionRef.current) return;
      await connectionRef.current.send('pomodoro:start', {
        roomId: s.room.id,
        sessionId: s.sessionId,
        cycleType,
        durationMinutes,
      });
    },
    [],
  );

  const togglePomodoro = useCallback(async () => {
    const s = stateRef.current;
    if (!s.room || !s.timer || !connectionRef.current) return;
    await connectionRef.current.send(
      s.timer.status === 'running' ? 'pomodoro:pause' : 'pomodoro:resume',
      { roomId: s.room.id },
    );
  }, []);

  const cancelPomodoro = useCallback(async () => {
    const s = stateRef.current;
    if (!s.room || !connectionRef.current) return;
    await connectionRef.current.send('pomodoro:cancel', { roomId: s.room.id });
  }, []);

  const closeRoom = useCallback(async () => {
    const s = stateRef.current;
    if (!s.room || !selectIsHost(s) || !connectionRef.current) return;
    setIsClosingRoom(true);
    setErrorMessage('');
    const res = await connectionRef.current.send('room:close', { roomId: s.room.id });
    if (!res.ok) {
      setIsClosingRoom(false);
    }
  }, []);

  const participants: RoomParticipant[] = useMemo(
    () =>
      others.map((p) => ({
        ...p,
        stream: p.socketId ? (streamsBySocketId[p.socketId] ?? null) : null,
      })),
    [others, streamsBySocketId],
  );

  const formattedPomodoroTime = formatCountdown(state.timer, nowMs, state.clockOffsetMs);

  const value: RoomContextValue = {
    room: state.room,
    sessionId: state.sessionId,
    connection: state.connection,
    isLurking: state.isLurking,
    phase: state.phase,
    timer: state.timer,
    formattedPomodoroTime,
    participants,
    visibleCount,
    connectedCount,
    messages: state.messages,
    myStatus,
    isHost,
    canControl,
    statusText: state.statusText,
    errorMessage,
    setErrorMessage,
    isJoiningRoom,
    isClosingRoom,
    isMicOn: localMedia.isMicOn,
    isCameraOn: localMedia.isCameraOn,
    hasLocalStream: Boolean(localMedia.localStreamRef.current),
    bindLocalVideo: localMedia.bindLocalVideo,
    toggleMic: localMedia.toggleMic,
    toggleCamera: localMedia.toggleCamera,
    enterRoom,
    cancelPendingJoin,
    leaveCurrentRoom,
    sendMessage,
    toggleReaction,
    setPhase,
    setStatus,
    startPomodoro,
    togglePomodoro,
    cancelPomodoro,
    closeRoom,
  };

  return <RoomContext.Provider value={value}>{children}</RoomContext.Provider>;
};

export function useRoom(): RoomContextValue {
  const ctx = useContext(RoomContext);
  if (!ctx) {
    throw new Error('useRoom must be used within a RoomProvider');
  }
  return ctx;
}
