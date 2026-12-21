import { useCallback, useEffect, useRef, useState } from 'react';
import type { Participant, ParticipantStatus, RoomPhase } from '../../../types/api';
import type { TypedSocket } from '../../../types/socket';
import type { RoomJoinedInitData, RoomParticipant } from '../types';

export interface UseRoomSocketOptions {
  socket: TypedSocket | null;
  roomId: string | null;
  isHost: boolean;
  onJoinedState?: (data: RoomJoinedInitData) => void;
  onInitiateOffer?: (socketId: string) => void | Promise<void>;
  onPeerLeave?: (socketId: string) => void;
  onRoomClosed?: (message: string) => void | Promise<void>;
  onStatusMessage?: (message: string) => void;
  onError?: (message: string) => void;
}

export function useRoomSocket({
  socket,
  roomId,
  isHost,
  onJoinedState,
  onInitiateOffer,
  onPeerLeave,
  onRoomClosed,
  onStatusMessage,
  onError,
}: UseRoomSocketOptions) {
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [roomPhase, setRoomPhase] = useState<RoomPhase>('PROBLEM');
  const [myStatus, setMyStatus] = useState<ParticipantStatus>('reading');
  const [isClosingRoom, setIsClosingRoom] = useState(false);

  const joinedRef = useRef(false);
  const selfSocketIdRef = useRef<string | null>(null);
  const handlersCleanupRef = useRef<(() => void) | null>(null);

  const onJoinedStateRef = useRef(onJoinedState);
  const onInitiateOfferRef = useRef(onInitiateOffer);
  const onPeerLeaveRef = useRef(onPeerLeave);
  const onRoomClosedRef = useRef(onRoomClosed);
  const onStatusMessageRef = useRef(onStatusMessage);
  const onErrorRef = useRef(onError);

  onJoinedStateRef.current = onJoinedState;
  onInitiateOfferRef.current = onInitiateOffer;
  onPeerLeaveRef.current = onPeerLeave;
  onRoomClosedRef.current = onRoomClosed;
  onStatusMessageRef.current = onStatusMessage;
  onErrorRef.current = onError;

  const syncParticipants = useCallback((next: Participant[]) => {
    setParticipants((current) =>
      (next || [])
        .filter((p) => p.socketId !== selfSocketIdRef.current)
        .map((p) => {
          const existing = current.find((c) => c.socketId === p.socketId);
          return { ...p, stream: existing?.stream || null };
        }),
    );
  }, []);

  const upsertParticipant = useCallback((p: Participant) => {
    if (p.socketId === selfSocketIdRef.current) return;
    setParticipants((current) => {
      const idx = current.findIndex((c) => c.socketId === p.socketId);
      if (idx >= 0) {
        const updated = [...current];
        updated[idx] = { ...updated[idx], ...p, stream: updated[idx].stream || null };
        return updated;
      }
      return [...current, { ...p, stream: null }];
    });
  }, []);

  const removeParticipant = useCallback((socketId: string) => {
    setParticipants((current) => current.filter((p) => p.socketId !== socketId));
    onPeerLeaveRef.current?.(socketId);
  }, []);

  const attachParticipantStream = useCallback((socketId: string, stream: MediaStream) => {
    setParticipants((current) =>
      current.map((p) => (p.socketId === socketId ? { ...p, stream } : p)),
    );
  }, []);

  const teardown = useCallback(() => {
    handlersCleanupRef.current?.();
    handlersCleanupRef.current = null;
    setParticipants([]);
    joinedRef.current = false;
  }, []);

  useEffect(() => {
    if (!socket) return;

    const handleRoomJoined = async ({
      participants: existing,
      selfSocketId,
      phase,
      pomodoroState,
      questions,
    }: {
      roomId: string;
      sessionId: string;
      participants: Participant[];
      selfSocketId: string;
      phase: RoomPhase;
      pomodoroState: RoomJoinedInitData['pomodoroState'];
      questions: RoomJoinedInitData['questions'];
    }) => {
      joinedRef.current = true;
      selfSocketIdRef.current = selfSocketId;
      syncParticipants(existing || []);
      if (phase) setRoomPhase(phase);
      onJoinedStateRef.current?.({ pomodoroState, questions });
      onStatusMessageRef.current?.('Connected live. Voice, camera, and chat are now active.');
      for (const p of existing || []) {
        await onInitiateOfferRef.current?.(p.socketId);
      }
    };

    const handleUserJoined = ({ participant }: { roomId: string; participant: Participant }) => {
      upsertParticipant(participant);
      onStatusMessageRef.current?.(
        `${participant.displayName || participant.username} joined the room.`,
      );
    };

    const handleUserLeft = ({ socketId }: { roomId: string; socketId: string }) => {
      removeParticipant(socketId);
    };

    const handlePresence = ({ participants: next }: { roomId: string; participants: Participant[] }) => {
      syncParticipants(next || []);
    };

    const handleParticipantMedia = ({ participant }: { roomId: string; participant: Participant }) => {
      upsertParticipant(participant);
    };

    const handleParticipantStatus = ({
      socketId,
      status,
    }: {
      roomId: string;
      socketId: string;
      userId: string;
      status: ParticipantStatus;
    }) => {
      setParticipants((current) =>
        current.map((p) => (p.socketId === socketId ? { ...p, status } : p)),
      );
    };

    const handlePhaseChanged = ({ phase }: { roomId: string; phase: RoomPhase }) => {
      setRoomPhase(phase);
      onStatusMessageRef.current?.(`Phase changed to ${phase}.`);
    };

    const handleRoomClosed = async ({ message }: { roomId: string; closedByUserId: string; message: string }) => {
      setIsClosingRoom(false);
      await onRoomClosedRef.current?.(message || 'The room has been closed by the host.');
    };

    const handleRoomCloseError = ({ message }: { roomId: string; message: string }) => {
      setIsClosingRoom(false);
      onErrorRef.current?.(message || 'Unable to close room.');
    };

    socket.on('room:joined', handleRoomJoined);
    socket.on('room:user-joined', handleUserJoined);
    socket.on('room:user-left', handleUserLeft);
    socket.on('room:presence', handlePresence);
    socket.on('participant:media', handleParticipantMedia);
    socket.on('participant:status', handleParticipantStatus);
    socket.on('room:phase:changed', handlePhaseChanged);
    socket.on('room:closed', handleRoomClosed);
    socket.on('room:close:error', handleRoomCloseError);

    const cleanup = () => {
      socket.off('room:joined', handleRoomJoined);
      socket.off('room:user-joined', handleUserJoined);
      socket.off('room:user-left', handleUserLeft);
      socket.off('room:presence', handlePresence);
      socket.off('participant:media', handleParticipantMedia);
      socket.off('participant:status', handleParticipantStatus);
      socket.off('room:phase:changed', handlePhaseChanged);
      socket.off('room:closed', handleRoomClosed);
      socket.off('room:close:error', handleRoomCloseError);
    };

    handlersCleanupRef.current = cleanup;
    return () => {
      cleanup();
      handlersCleanupRef.current = null;
    };
  }, [removeParticipant, socket, syncParticipants, upsertParticipant]);

  const handleSetPhase = useCallback(
    (phase: RoomPhase) => {
      if (!socket || !roomId) return;
      socket.emit('room:phase:set', { roomId, phase });
    },
    [roomId, socket],
  );

  const handleSetStatus = useCallback(
    (status: ParticipantStatus) => {
      setMyStatus(status);
      if (socket && roomId) {
        socket.emit('participant:status', { roomId, status });
      }
    },
    [roomId, socket],
  );

  const handleCloseRoom = useCallback(() => {
    if (!socket || !roomId || !isHost) return;
    setIsClosingRoom(true);
    onErrorRef.current?.('');
    socket.emit('room:close', { roomId });
  }, [isHost, roomId, socket]);

  return {
    participants,
    setParticipants,
    roomPhase,
    setRoomPhase,
    myStatus,
    setMyStatus,
    isClosingRoom,
    setIsClosingRoom,
    joinedRef,
    selfSocketIdRef,
    attachParticipantStream,
    handleSetPhase,
    handleSetStatus,
    handleCloseRoom,
    teardown,
  };
}
