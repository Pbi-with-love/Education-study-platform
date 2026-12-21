import type { HandlerDeps } from '../types.ts';
export function registerPresence({ socket, io, store }: HandlerDeps) {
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
