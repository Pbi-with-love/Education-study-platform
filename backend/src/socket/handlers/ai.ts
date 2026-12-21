import type { HandlerDeps } from '../types.ts';
export function registerAi({ io, socket, store, realtime, broadcast }: HandlerDeps) {
  const { getOrCreateMeta, addRecentMessage, getRecentMessages } = store;
  function sendPrivateAiMessage(text: string) {
    socket.emit('ai:private:new', {
      id: `priv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      body: text,
      createdAt: new Date().toISOString(),
    });
  }

  socket.on('ai:room:ask', async ({ roomId, sessionId, body }) => {
    if (!roomId || !String(body || '').trim()) return;
    if (!(await realtime.isHost(roomId, socket.data.user.id))) return; // host only

    const trimmed = String(body).trim();
    const meta = getOrCreateMeta(roomId);
    const senderName = socket.data.user.display_name || socket.data.user.username;

    // broadcast host's question to room so everyone sees it
    io.to(roomId).emit('ai:room:new', {
      id: `q-${Date.now()}`,
      body: trimmed,
      createdAt: new Date().toISOString(),
      senderName,
      senderAvatarUrl:
        socket.data.user.avatar_url ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${socket.data.user.id}`,
      isQuestion: true,
    });

    addRecentMessage(roomId, senderName, trimmed);
    const recentMessages = getRecentMessages(roomId);
    const text = await realtime.ai.directReply(
      roomId,
      meta.roomTitle,
      meta.phase,
      trimmed,
      senderName,
      recentMessages,
    );
    if (text) await broadcast(roomId, sessionId, text);
  });

  // ─── Private AI (per-user private conversation) ─────────────────────────
  socket.on('ai:private:ask', async ({ body }) => {
    if (!String(body || '').trim()) return;
    const user = socket.data.user;
    const trimmed = String(body).trim();
    const text = await realtime.ai.privateReply(user.id, trimmed, user.display_name || user.username);
    if (text) sendPrivateAiMessage(text);
  });
}
