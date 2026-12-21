import type { HandlerDeps } from '../types.ts';
export function registerQuestions({ io, socket, store, realtime }: HandlerDeps) {
  const { roomMeta, getOrCreateMeta } = store;
  socket.on('question:ask', ({ roomId, body, isAnonymous }) => {
    if (!roomId || !String(body || '').trim()) return;

    const user = socket.data.user;
    const meta = getOrCreateMeta(roomId);
    const trimmedBody = String(body).trim();

    const question = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      body: trimmedBody,
      isAnonymous: Boolean(isAnonymous),
      senderUserId: user.id,
      senderName: isAnonymous ? 'Anonymous' : user.display_name || user.username,
      voteCount: 0,
      voters: new Set<string>(),
      createdAt: new Date().toISOString(),
    };

    meta.questions.push(question);

    io.to(roomId).emit('question:new', {
      id: question.id,
      body: question.body,
      isAnonymous: question.isAnonymous,
      senderName: question.senderName,
      voteCount: question.voteCount,
      createdAt: question.createdAt,
    });
  });

  socket.on('question:upvote', ({ roomId, questionId }) => {
    if (!roomId || !questionId) return;

    const meta = roomMeta.get(roomId);
    if (!meta) return;

    const question = meta.questions.find((q) => q.id === questionId);
    if (!question) return;

    const userId = socket.data.user.id;
    realtime.toggleVote(question, userId);
    io.to(roomId).emit('question:upvoted', {
      roomId,
      questionId,
      voteCount: question.voteCount,
    });
  });
}
