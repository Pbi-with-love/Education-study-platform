import { guard, type RoomSocket, type RoomServer } from '../../platform/socket.ts';
import { defaultAvatarUrl } from '../identity/index.ts';
import type { DiscussionService } from './service.ts';
export function registerDiscussion(socket: RoomSocket, io: RoomServer, service: DiscussionService) {
  socket.on(
    'chat:send',
    guard('chat:send', async ({ roomId, sessionId, body }) => {
      const trimmedBody = String(body || '').trim();
      if (!roomId || !sessionId || !trimmedBody) return;

      const user = socket.data.user;
      const senderName = user.display_name || user.username || user.email;
      const { rows } = await service.recordChat(roomId, sessionId, user.id, trimmedBody);
      io.to(roomId).emit('chat:new', {
        id: rows[0].id,
        roomId,
        sessionId,
        body: trimmedBody,
        createdAt: rows[0].created_at.toISOString(),
        senderUserId: user.id,
        senderName,
        senderAvatarUrl: user.avatar_url || defaultAvatarUrl(user.id),
        messageType: 'text',
      });
    }),
  );
  socket.on('reaction:send', async ({ roomId, messageId, reaction }) => {
    if (!roomId || !messageId || !reaction) return;

    const user = socket.data.user;
    const validReactions = ['👍', '🤯', '❓', '🔥', '💯'];
    if (!validReactions.includes(reaction)) return;

    try {
      await service.addReaction(messageId, user.id, reaction);

      io.to(roomId).emit('reaction:new', {
        roomId,
        messageId,
        reaction,
        userId: user.id,
        username: user.display_name || user.username,
      });
    } catch {
      // Message may not exist, ignore
    }
  });

  socket.on('reaction:remove', async ({ roomId, messageId, reaction }) => {
    if (!roomId || !messageId || !reaction) return;

    const user = socket.data.user;

    try {
      await service.removeReaction(messageId, user.id, reaction);

      io.to(roomId).emit('reaction:removed', {
        roomId,
        messageId,
        reaction,
        userId: user.id,
      });
    } catch {
      /* Ignore missing messages. */
    }
  });
}
