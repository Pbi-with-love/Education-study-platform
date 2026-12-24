import { AppError, type Pipeline } from '../../platform/pipeline.ts';
import type { RoomSocket, RoomServer } from '../../platform/socket.ts';
import type { SessionService } from './service.ts';
import type { Access } from '../rooms/index.ts';
import { defaultAvatarUrl } from '../identity/index.ts';
import { createRoomStore, type RoomStore } from './roomStore.ts';
import type { createPomodoroService } from './pomodoro.ts';
import { registerSignaling } from './signaling.socket.ts';
type HandlerDeps = {
  io: RoomServer;
  socket: RoomSocket;
  store: RoomStore;
  sessions: Pick<SessionService, 'socketRoom' | 'recheckSocketMember'>;
  pipe: Pipeline<Access>;
  pomodoro: ReturnType<typeof createPomodoroService>;
};
export function createSocketHandlers(
  io: RoomServer,
  sessions: HandlerDeps['sessions'],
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
        member.data.isLurker = false;
      }
    }
    store.cleanupRoom(roomId);
  }

  function removeSockets(roomId: string, userId: string, reason: 'kicked' | 'banned') {
    for (const id of io.sockets.adapter.rooms.get(roomId) ?? []) {
      const member = io.sockets.sockets.get(id);
      if (member?.data.user.id !== userId || member.data.roomId !== roomId) continue;
      member.emit('member:removed', { roomId, userId, reason });
      leaveRoom(member, store);
    }
  }

  function registerSocket(socket: RoomSocket, pipe: Pipeline<Access>) {
    const deps = { socket, pipe, io, sessions, pomodoro, store };
    registerRoom(deps);
    registerPresence(deps);
    registerPomodoro(deps);
    registerSignaling(socket, pipe);
  }
  return { registerSocket, removeSockets, announceClosed, phase: (id: string) => store.getOrCreateMeta(id).phase };
}
function leaveRoom(socket: RoomSocket, store: RoomStore) {
  const { roomPresence, roomLurkers, mapParticipant, cleanupRoom } = store;
  const { roomId, isLurker } = socket.data;
  if (!roomId) return;
  void socket.leave(roomId);
  socket.data.roomId = null;
  socket.data.sessionId = null;
  socket.data.isLurker = false;
  const state = roomPresence.get(roomId);
  const lurkers = roomLurkers.get(roomId);
  if (isLurker) lurkers?.delete(socket.id);
  else if (state?.delete(socket.id)) {
    if (state?.size) {
      socket.to(roomId).emit('room:presence', {
        roomId,
        participants: Array.from(state.values()).map(mapParticipant),
      });
    }
    socket.to(roomId).emit('room:user-left', { roomId, socketId: socket.id });
  }
  if (!state?.size && !lurkers?.size) cleanupRoom(roomId);
}

function registerRoom({ io, socket, store, sessions, pipe }: HandlerDeps) {
  const {
    roomLurkers,
    getOrCreateMeta,
    mapParticipant,
    getRoomState,
    getPomodoroSyncPayload,
  } = store;
  const leave = () => leaveRoom(socket, store);
  pipe.on('room:leave', 'viewer', leave);
  pipe.disconnect(leave);

  pipe.on(
    'room:join',
    'viewer',
    async ({ roomId: requested, mediaState, lurk }, { user: currentUser }) => {
      const { roomId, sessionId } = await sessions.socketRoom(requested, currentUser.id);
      if (!socket.connected) return;
      if (socket.data.roomId !== roomId || socket.data.isLurker !== Boolean(lurk)) leave();

      socket.data.roomId = roomId;
      socket.data.sessionId = sessionId;
      socket.data.isLurker = Boolean(lurk);

      // Removal can commit between socketRoom and registration in the adapter.
      try {
        await socket.join(roomId);
        await sessions.recheckSocketMember(roomId, currentUser.id);
      } catch (error) {
        if (socket.data.roomId !== roomId) throw new AppError('NOT_IN_ROOM');
        leave();
        throw error;
      }
      if (socket.data.roomId !== roomId) throw new AppError('NOT_IN_ROOM');
      if (!socket.connected) return;

      const state = getRoomState(roomId);
      const meta = getOrCreateMeta(roomId);

      const existing = state.get(socket.id);
      socket.emit('room:joined', {
        roomId,
        sessionId,
        participants: Array.from(state.values())
          .filter((member) => member.socketId !== socket.id)
          .map(mapParticipant),
        selfSocketId: socket.id,
        phase: meta.phase,
        pomodoroState: getPomodoroSyncPayload(roomId),
        isLurker: Boolean(lurk),
      });

      if (lurk) {
        if (!roomLurkers.has(roomId)) roomLurkers.set(roomId, new Set());
        roomLurkers.get(roomId)!.add(socket.id);
        return;
      }
      if (existing) return;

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

      state.set(socket.id, participant);

      socket.to(roomId).emit('room:user-joined', {
        roomId,
        participant: mapParticipant(participant),
      });

      io.to(roomId).emit('room:presence', {
        roomId,
        participants: Array.from(state.values()).map(mapParticipant),
      });
    },
  );

  pipe.on('room:phase:set', 'host', ({ phase }, { roomId }) => {
    getOrCreateMeta(roomId).phase = phase;
    io.to(roomId).emit('room:phase:changed', { roomId, phase });
  });
}
function registerPresence({ socket, io, store, pipe }: HandlerDeps) {
  const { roomPresence, mapParticipant } = store;
  pipe.on('participant:status', 'member', ({ status }, { roomId, user }) => {
    const state = roomPresence.get(roomId);
    if (!state?.has(socket.id)) return;

    const participant = state.get(socket.id)!;
    participant.status = status;

    io.to(roomId).emit('participant:status', {
      roomId,
      socketId: socket.id,
      userId: user.id,
      status,
    });
  });

  // ─── Media State ────────────────────────────────────────────────────────
  pipe.on('participant:media', 'member', ({ isMicOn, isCameraOn }, { roomId }) => {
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

  pipe.on('participant:screen-share', 'member', ({ isScreenSharing }, { roomId }) => {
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
function registerPomodoro({ io, pipe, store, pomodoro }: HandlerDeps) {
  for (const action of ['start', 'pause', 'resume', 'cancel'] as const) {
    const event = `pomodoro:${action}` as const;
    pipe.on(event, 'host', async (payload, { roomId, sessionId, user }) => {
      // The timer service signals a transition by emitting sync or ended before returning.
      let changed = false;
      await pomodoro[action](store, user.id, { ...payload, roomId, sessionId }, (name, data) => {
        changed = true;
        io.to(roomId).emit(name, data);
      });
      if (!changed) throw new AppError('INVALID_STATE');
    });
  }
}
