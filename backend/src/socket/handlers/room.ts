import type { HandlerDeps } from '../types.ts';
import type { RoomSocket } from '../types.ts';
export function registerRoom({ io, socket, store, realtime, broadcast }: HandlerDeps) {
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
    socket.leave(roomId);

    if (state.size === 0) {
      cleanupRoom(roomId);
      realtime.ai.clearRoomHistory(roomId);
      return;
    }

    socket.to(roomId).emit('room:presence', {
      roomId,
      participants: Array.from(state.values()).map(mapParticipant),
    });
  }

  socket.on('room:join', async ({ roomId, sessionId, mediaState, lurk }) => {
    if (!roomId || !sessionId) return;

    const state = getRoomState(roomId);
    // Load room title for AI context
    const roomData = await realtime.loadRoom(roomId);
    const meta = getOrCreateMeta(roomId, roomData?.title || '');
    const currentUser = socket.data.user;

    socket.data.roomId = roomId;
    socket.data.sessionId = sessionId;
    socket.data.isLurker = Boolean(lurk);

    socket.join(roomId);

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
        questions: meta.questions,
        isLurker: true,
      });
      return;
    }

    const participant = {
      socketId: socket.id,
      userId: currentUser.id,
      username: currentUser.username,
      displayName: currentUser.display_name,
      avatarUrl:
        currentUser.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${currentUser.id}`,
      headline: currentUser.headline,
      level: currentUser.level,
      isMicOn: Boolean(mediaState?.isMicOn),
      isCameraOn: Boolean(mediaState?.isCameraOn),
      isScreenSharing: Boolean(mediaState?.isScreenSharing),
      status: 'reading',
    };

    const existingParticipants = Array.from(state.values()).map(mapParticipant);
    const isFirstUser = existingParticipants.length === 0;

    state.set(socket.id, participant);

    socket.emit('room:joined', {
      roomId,
      sessionId,
      participants: existingParticipants,
      selfSocketId: socket.id,
      phase: meta.phase,
      pomodoroState: getPomodoroSyncPayload(roomId),
      questions: meta.questions,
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

    // Cold start: inject warm-up if first user in empty room
    if (isFirstUser) {
      if (meta.coldStartTimeoutId) clearTimeout(meta.coldStartTimeoutId);
      meta.coldStartTimeoutId = setTimeout(async () => {
        const currentState = roomPresence.get(roomId);
        if (!currentState || currentState.size === 0) return;
        const text = await realtime.ai.warmup(roomId, meta.roomTitle, meta.phase);
        if (text) await broadcast(roomId, sessionId, text);
      }, 4000);
    } else {
      // Welcome subsequent users with a static message — no API call
      const userName = currentUser.display_name || currentUser.username;
      broadcast(roomId, sessionId, `👋 Welcome **${userName}** to the room!`);
    }

    // Start/reset inactivity timer
    realtime.resetInactivityTimer(store, broadcast, roomId, sessionId);
  });

  // ─── Room Leave ─────────────────────────────────────────────────────────
  socket.on('room:leave', ({ roomId }) => {
    if (!roomId) return;

    if (socket.data.isLurker) {
      const lurkers = roomLurkers.get(roomId);
      if (lurkers) lurkers.delete(socket.id);
      socket.leave(roomId);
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
  socket.on('room:phase:set', async ({ roomId, phase }) => {
    if (!roomId || !['PROBLEM', 'DISCUSSION', 'SOLUTION'].includes(phase)) return;

    if (!(await realtime.isHost(roomId, socket.data.user.id))) return;

    const meta = getOrCreateMeta(roomId);
    meta.phase = phase;

    io.to(roomId).emit('room:phase:changed', { roomId, phase });
  });

  socket.on('room:close', async ({ roomId }) => {
    if (!roomId) return;

    if (!(await realtime.isHost(roomId, socket.data.user.id))) {
      socket.emit('room:close:error', { roomId, message: 'Only the room creator can close this room.' });
      return;
    }

    await realtime.close(roomId);

    io.to(roomId).emit('room:closed', {
      roomId,
      closedByUserId: socket.data.user.id,
      message: 'The room host has closed this room.',
    });

    const state = roomPresence.get(roomId);
    if (state) {
      for (const socketId of state.keys()) {
        const memberSocket = io.sockets.sockets.get(socketId);
        if (memberSocket) {
          memberSocket.leave(roomId);
          memberSocket.data.roomId = null;
          memberSocket.data.sessionId = null;
        }
      }
    }

    cleanupRoom(roomId);
    realtime.ai.clearRoomHistory(roomId);
  });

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
