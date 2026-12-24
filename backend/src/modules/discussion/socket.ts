import type { RoomPhase } from '@nexus/contracts';
import { AppError, type Pipeline } from '../../platform/pipeline.ts';
import type { RoomServer } from '../../platform/socket.ts';
import { defaultAvatarUrl } from '../identity/index.ts';
import type { Access } from '../rooms/index.ts';
import type { DiscussionService } from './service.ts';
import { canChat } from './policy.ts';

export function registerDiscussion(
  pipe: Pipeline<Access>,
  io: RoomServer,
  service: DiscussionService,
  phase: (roomId: string) => Promise<RoomPhase>,
  allowChat: (userId: string) => boolean,
) {
  pipe.on(
    'chat:send',
    'member',
    async ({ body }, { roomId, sessionId, user }) => {
      const denial = canChat(await phase(roomId));
      if (denial) throw new AppError(denial);
      const { rows } = await service.recordChat(roomId, sessionId, user.id, body);
      io.to(roomId).emit('chat:new', {
        id: rows[0].id,
        roomId,
        sessionId,
        body,
        createdAt: rows[0].created_at.toISOString(),
        senderUserId: user.id,
        senderName: user.display_name || user.username || user.email,
        senderAvatarUrl: user.avatar_url || defaultAvatarUrl(user.id),
        messageType: 'text',
      });
    },
    allowChat,
  );

  pipe.on('reaction:send', 'member', async ({ messageId, reaction }, { roomId, user }) => {
    await service.react('addReaction', roomId, messageId, user.id, reaction);
    io.to(roomId).emit('reaction:new', {
      roomId,
      messageId,
      reaction,
      userId: user.id,
      username: user.display_name || user.username,
    });
  });

  pipe.on('reaction:remove', 'member', async ({ messageId, reaction }, { roomId, user }) => {
    await service.react('removeReaction', roomId, messageId, user.id, reaction);
    io.to(roomId).emit('reaction:removed', { roomId, messageId, reaction, userId: user.id });
  });
}
