import type { HandlerDeps } from '../types.ts';
export function registerChat({ io, socket, store, realtime, broadcast }: HandlerDeps) {
  socket.on('chat:send', ({ roomId, sessionId, body }) => {
    const trimmedBody = String(body || '').trim();
    if (!roomId || !sessionId || !trimmedBody) return;

    const user = socket.data.user;
    const senderName = user.display_name || user.username || user.email;
    const msgId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const createdAt = new Date().toISOString();

    // Emit immediately so all clients see the message without waiting for DB
    io.to(roomId).emit('chat:new', {
      id: msgId,
      roomId,
      sessionId,
      body: trimmedBody,
      createdAt,
      senderUserId: user.id,
      senderName,
      senderAvatarUrl: user.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.id}`,
      messageType: 'text',
    });

    realtime.recordChat(store, broadcast, roomId, sessionId, user.id, senderName, trimmedBody);
  });
}
