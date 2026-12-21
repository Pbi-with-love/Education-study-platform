import type { HandlerDeps } from '../types.ts';
export function registerReactions({ io, socket, realtime }: HandlerDeps) {
  socket.on('reaction:send', async ({ roomId, messageId, reaction }) => {
    if (!roomId || !messageId || !reaction) return;

    const user = socket.data.user;
    const validReactions = ['👍', '🤯', '❓', '🔥', '💯'];
    if (!validReactions.includes(reaction)) return;

    try {
      await realtime.addReaction(messageId, user.id, reaction);

      io.to(roomId).emit('reaction:new', {
        roomId,
        messageId,
        reaction,
        userId: user.id,
        username: user.display_name || user.username,
      });
    } catch (_) {
      // Message may not exist, ignore
    }
  });

  socket.on('reaction:remove', async ({ roomId, messageId, reaction }) => {
    if (!roomId || !messageId || !reaction) return;

    const user = socket.data.user;

    try {
      await realtime.removeReaction(messageId, user.id, reaction);

      io.to(roomId).emit('reaction:removed', {
        roomId,
        messageId,
        reaction,
        userId: user.id,
      });
    } catch (_) {}
  });
}
