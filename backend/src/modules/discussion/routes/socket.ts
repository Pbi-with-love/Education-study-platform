import type { Sessions } from '../../sessions/index.ts';
import type { RoomSnapshot } from '@nexus/contracts';
import type { Pipeline } from '../../../platform/pipeline.ts';
import type { RoomServer } from '../../../platform/socket.ts';
import type { Access } from '../../rooms/index.ts';
import type { QuestionService } from '../services/questions.ts';
import type { DiscussionService } from '../services/service.ts';

export function registerDiscussion(
  pipe: Pipeline<Access>,
  io: RoomServer,
  service: DiscussionService,
  rhythm: Sessions['rhythm'],
  allowChat: (userId: string) => boolean,
  questions: QuestionService,
  allowAsk: (userId: string) => boolean,
) {
  function publish(roomId: string, userId: string, change: Awaited<ReturnType<QuestionService['vote']>>) {
    if (!change) return;
    io.to(roomId).emit('question:updated', { roomId, question: change.question });
    if (!change.mine) return;
    for (const id of io.sockets.adapter.rooms.get(roomId) ?? []) {
      const tab = io.sockets.sockets.get(id);
      if (tab?.data.user.id === userId) tab.emit('question:mine', { roomId, ...change.mine });
    }
  }

  pipe.on('message:delete', 'member', async ({ roomId, messageId }, sender) => {
    const change = await service.deleteMessage(sender, messageId);
    if (!change) return;
    io.to(roomId).emit('message:deleted', { roomId, messageId });
    if (change.question) io.to(roomId).emit('question:updated', { roomId, question: change.question });
  });
  pipe.on('question:delete', 'member', async ({ roomId, questionId }, sender) => {
    if (await questions.deleteQuestion(sender, questionId))
      io.to(roomId).emit('question:deleted', { roomId, questionId });
  });
  pipe.on('question:ask', 'member', async (input, sender) => {
    publish(sender.roomId, sender.user.id, await questions.ask(sender, input));
  }, allowAsk);
  pipe.on('question:vote', 'member', async (input, sender) => {
    publish(sender.roomId, sender.user.id, await questions.vote(sender, input));
  });
  pipe.on('question:accept', 'member', async (input, sender) => {
    publish(sender.roomId, sender.user.id, await questions.accept(sender, input));
  });

  pipe.on(
    'chat:send',
    'member',
    async (payload, context) => {
      const { message, isNew, question } = await service.sendChat(context, payload, () => rhythm(context.roomId));
      if (isNew) io.to(context.roomId).emit('chat:new', message);
      if (question) io.to(context.roomId).emit('question:updated', { roomId: context.roomId, question });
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
