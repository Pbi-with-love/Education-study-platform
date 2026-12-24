import type { RoomPhase, RoomSnapshot } from '@nexus/contracts';
import type { Pipeline } from '../../platform/pipeline.ts';
import type { RoomServer } from '../../platform/socket.ts';
import type { Access } from '../rooms/index.ts';
import type { DiscussionService } from './service.ts';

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
    async (payload, context) => {
      const { message, isNew } = await service.sendChat(context, payload, () => phase(context.roomId));
      if (isNew) io.to(context.roomId).emit('chat:new', message);
      // shortcut: the pipeline only types a snapshot as ack data; widen it when platform/ is in scope.
      return message as unknown as RoomSnapshot;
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
