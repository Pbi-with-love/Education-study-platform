import { guard, type RoomSocket, type RoomServer } from '../../platform/socket.ts';
import type { Rooms } from '../rooms/index.ts';
import { defaultAvatarUrl } from '../identity/index.ts';
import { createRoomStore, type RoomStore } from './roomStore.ts';
import type { createPomodoroService } from './pomodoro.ts';
import { registerSignaling } from './signaling.socket.ts';
type HandlerDeps = {
  io: RoomServer;
  socket: RoomSocket;
  store: RoomStore;
  rooms: Pick<Rooms, 'isActive' | 'isHost'>;
  pomodoro: ReturnType<typeof createPomodoroService>;
};
export function createSocketHandlers(
  io: RoomServer,
  rooms: HandlerDeps['rooms'],
  pomodoro: HandlerDeps['pomodoro'],
) {
  const store = createRoomStore();
  function announceClosed(roomId: string, closedByUserId: string) {
    io.to(roomId).emit('room:closed', {
      roomId,
      closedByUserId,
      message: 'The room host has closed this room.',
    });
    for (const id of io.sockets.adapter.rooms.get(roomId) ?? []) {
      const member = io.sockets.sockets.get(id);
      if (!member) continue;
      void member.leave(roomId);
      if (member.data.roomId === roomId) {
        member.data.roomId = null;
        member.data.sessionId = null;
      }
    }
    store.cleanupRoom(roomId);
  }

  function registerSocket(socket: RoomSocket) {
    const deps = { socket, io, rooms, pomodoro, store };
    registerRoom(deps);
    registerPresence(deps);
    registerPomodoro(deps);
    registerSignaling(socket);
  }
  return { registerSocket, announceClosed };
}
function registerRoom({ io, socket, store, rooms }: HandlerDeps) {
  const {
    roomPresence,
    roomLurkers,
    getOrCreateMeta,
    mapParticipant,
    getRoomState,
    getPomodoroSyncPayload,
    cleanupRoom,
  } = store;
  function removeFromRoom(socket: RoomSocket, roomId: string) {
    const state = roomPresence.get(roomId);
    if (!state) return;

    state.delete(socket.id);
    void socket.leave(roomId);

    if (state.size === 0) {
      cleanupRoom(roomId);
      return;
    }

    socket.to(roomId).emit('room:presence', {
      roomId,
      participants: Array.from(state.values()).map(mapParticipant),
    });
  }

  socket.on(
    'room:join',
    guard('room:join', async ({ roomId, sessionId, mediaState, lurk }) => {
      if (!roomId || !sessionId) return;
      if (!(await rooms.isActive(roomId)) || !socket.connected) return;

      const state = getRoomState(roomId);
      const meta = getOrCreateMeta(roomId);
      const currentUser = socket.data.user;

      socket.data.roomId = roomId;
      socket.data.sessionId = sessionId;
      socket.data.isLurker = Boolean(lurk);

      void socket.join(roomId);

      if (lurk) {
        // Lurk mode: invisible participant
        if (!roomLurkers.has(roomId)) roomLurkers.set(roomId, new Set());
        roomLurkers.get(roomId)!.add(socket.id);

        socket.emit('room:joined', {
          roomId,
          sessionId,
          participants: Array.from(state.values()).map(mapParticipant),
          selfSocketId: socket.id,
          phase: meta.phase,
          pomodoroState: getPomodoroSyncPayload(roomId),
          isLurker: true,
        });
        return;
      }

      const participant = {
        socketId: socket.id,
        userId: currentUser.id,
        username: currentUser.username,
        displayName: currentUser.display_name,
        avatarUrl: currentUser.avatar_url || defaultAvatarUrl(currentUser.id),
        headline: currentUser.headline,
        level: currentUser.level,
        isMicOn: Boolean(mediaState?.isMicOn),
        isCameraOn: Boolean(mediaState?.isCameraOn),
        isScreenSharing: Boolean(mediaState?.isScreenSharing),
        status: 'reading' as const,
      };

      const existingParticipants = Array.from(state.values()).map(mapParticipant);

      state.set(socket.id, participant);

      socket.emit('room:joined', {
        roomId,
        sessionId,
        participants: existingParticipants,
        selfSocketId: socket.id,
        phase: meta.phase,
        pomodoroState: getPomodoroSyncPayload(roomId),
        isLurker: false,
      });

      socket.to(roomId).emit('room:user-joined', {
        roomId,
        participant: mapParticipant(participant),
      });

      io.to(roomId).emit('room:presence', {
        roomId,
        participants: Array.from(state.values()).map(mapParticipant),
      });
    }),
  );

  // ─── Room Leave ─────────────────────────────────────────────────────────
  socket.on('room:leave', ({ roomId }) => {
    if (!roomId) return;

    if (socket.data.isLurker) {
      const lurkers = roomLurkers.get(roomId);
      if (lurkers) lurkers.delete(socket.id);
      void socket.leave(roomId);
      socket.data.roomId = null;
      socket.data.sessionId = null;
      return;
    }

    removeFromRoom(socket, roomId);
    socket.to(roomId).emit('room:user-left', { roomId, socketId: socket.id });
    socket.data.roomId = null;
    socket.data.sessionId = null;
  });

  // ─── Phase Control ──────────────────────────────────────────────────────
  socket.on(
    'room:phase:set',
    guard('room:phase:set', async ({ roomId, phase }) => {
      if (!roomId || !['PROBLEM', 'DISCUSSION', 'SOLUTION'].includes(phase)) return;

      if (!(await rooms.isHost(roomId, socket.data.user.id))) return;

      const meta = getOrCreateMeta(roomId);
      meta.phase = phase;

      io.to(roomId).emit('room:phase:changed', { roomId, phase });
    }),
  );

  // ─── Disconnect ──────────────────────────────────────────────────────────
  socket.on('disconnect', () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;

    if (socket.data.isLurker) {
      const lurkers = roomLurkers.get(roomId);
      if (lurkers) lurkers.delete(socket.id);
      return;
    }

    removeFromRoom(socket, roomId);
    socket.to(roomId).emit('room:user-left', { roomId, socketId: socket.id });
  });
}
function registerPresence({ socket, io, store }: HandlerDeps) {
  const { roomPresence, mapParticipant } = store;
  socket.on('participant:status', ({ roomId, status }) => {
    if (!['coding', 'reading', 'stuck'].includes(status)) return;

    const state = roomPresence.get(roomId);
    if (!state?.has(socket.id)) return;

    const participant = state.get(socket.id)!;
    participant.status = status;

    io.to(roomId).emit('participant:status', {
      roomId,
      socketId: socket.id,
      userId: socket.data.user.id,
      status,
    });
  });

  // ─── Media State ────────────────────────────────────────────────────────
  socket.on('participant:media', ({ roomId, isMicOn, isCameraOn }) => {
    const state = roomPresence.get(roomId);
    if (!state?.has(socket.id)) return;

    const participant = state.get(socket.id)!;
    participant.isMicOn = Boolean(isMicOn);
    participant.isCameraOn = Boolean(isCameraOn);

    io.to(roomId).emit('participant:media', {
      roomId,
      participant: mapParticipant(participant),
    });
  });

  socket.on('participant:screen-share', ({ roomId, isScreenSharing }) => {
    const state = roomPresence.get(roomId);
    if (!state?.has(socket.id)) return;

    const participant = state.get(socket.id)!;
    participant.isScreenSharing = Boolean(isScreenSharing);

    io.to(roomId).emit('participant:screen-share', {
      roomId,
      participant: mapParticipant(participant),
    });
  });
}
function registerPomodoro({ io, socket, store, pomodoro }: HandlerDeps) {
  for (const action of ['start', 'pause', 'resume', 'cancel'] as const) {
    const event = `pomodoro:${action}` as const;
    socket.on(
      event,
      guard(event, (data) =>
        pomodoro[action](store, socket.data.user.id, data, (name, payload) =>
          io.to(data.roomId).emit(name, payload),
        ),
      ),
    );
  }
}
