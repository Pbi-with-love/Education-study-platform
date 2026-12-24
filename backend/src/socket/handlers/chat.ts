import { guard } from '../../platform/socket.ts';
import type { HandlerDeps } from '../types.ts';
export function registerChat({ io, socket, realtime }: HandlerDeps) {
  socket.on('chat:send', guard('chat:send', async ({ roomId, sessionId, body }) => {
    const trimmedBody = String(body || '').trim();
    if (!roomId || !sessionId || !trimmedBody) return;

    const user = socket.data.user;
    const senderName = user.display_name || user.username || user.email;
    const { rows } = await realtime.recordChat(roomId, sessionId, user.id, trimmedBody);
    io.to(roomId).emit('chat:new', {
      id: rows[0].id,
      roomId,
      sessionId,
      body: trimmedBody,
      createdAt: rows[0].created_at.toISOString(),
      senderUserId: user.id,
      senderName,
      senderAvatarUrl: user.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.id}`,
      messageType: 'text',
    });
  }));
}
