import type { RealtimeRepository } from '../repositories/realtimeRepository.ts';
import type { RoomStore, Question } from '../socket/roomStore.ts';
import type { Broadcast } from '../socket/types.ts';
import type { AiClient } from '../ai/index.ts';
export function createRealtimeService({ repo, ai }: { repo: RealtimeRepository; ai: AiClient }) {
  async function loadSocketUser(userId: string) {
    const result = await repo.socketUser(userId);
    return result.rows[0] || null;
  }

  async function loadRoom(roomId: string) {
    const result = await repo.room(roomId);
    return result.rows[0] || null;
  }

  async function persistAiMessage(roomId: string, sessionId: string, body: string) {
    const result = await repo.persistAi(roomId, sessionId, body);
    return result.rows[0];
  }

  async function isHost(roomId: string, userId: string) {
    const room = await loadRoom(roomId);
    return Boolean(room && room.host_user_id === userId);
  }
  async function close(roomId: string) {
    await repo.archive(roomId);
    await repo.endSessions(roomId);
  }
  function toggleVote(question: Question, userId: string) {
    if (question.voters.has(userId)) {
      // Toggle off
      question.voters.delete(userId);
      question.voteCount = Math.max(0, question.voteCount - 1);
    } else {
      question.voters.add(userId);
      question.voteCount += 1;
    }
  }
  function resetInactivityTimer(store: RoomStore, broadcast: Broadcast, roomId: string, sessionId: string) {
    const { roomMeta, roomPresence, getRecentMessages } = store;
    const meta = roomMeta.get(roomId);
    if (!meta) return;

    if (meta.inactivityTimeoutId) {
      clearTimeout(meta.inactivityTimeoutId);
    }

    meta.lastActivityAt = Date.now();
    meta.inactivityTimeoutId = setTimeout(
      async () => {
        const state = roomPresence.get(roomId);
        if (!state || state.size === 0) return;

        const recentMessages = getRecentMessages(roomId);
        const text = await ai.inactivityHint(roomId, meta.roomTitle, meta.phase, recentMessages);
        if (text) await broadcast(roomId, sessionId, text);

        resetInactivityTimer(store, broadcast, roomId, sessionId);
      },
      10 * 60 * 1000,
    );
  }

  function recordChat(
    store: RoomStore,
    broadcast: Broadcast,
    roomId: string,
    sessionId: string,
    userId: string,
    senderName: string,
    trimmedBody: string,
  ) {
    const { roomMeta, getRecentMessages, addRecentMessage } = store;
    repo
      .persistChat(roomId, sessionId, userId, trimmedBody)
      .catch((err) => console.error('[chat:send] DB persist error:', err.message));

    // Track message for AI context
    addRecentMessage(roomId, senderName, trimmedBody);

    // Reset inactivity timer
    resetInactivityTimer(store, broadcast, roomId, sessionId);

    // Cancel cold start if chat happened quickly
    const meta = roomMeta.get(roomId);
    if (meta?.coldStartTimeoutId) {
      clearTimeout(meta.coldStartTimeoutId);
      meta.coldStartTimeoutId = null;
    }

    // AI debate trigger: every 5th message in DISCUSSION or SOLUTION, 30% chance
    if (meta) {
      meta.messageCount = (meta.messageCount || 0) + 1;
      if (
        meta.messageCount % 5 === 0 &&
        ['DISCUSSION', 'SOLUTION'].includes(meta.phase) &&
        Math.random() < 0.3
      ) {
        setTimeout(async () => {
          const recentMessages = getRecentMessages(roomId);
          const text = await ai.debateChallenge(roomId, meta.roomTitle, meta.phase, recentMessages);
          if (text) await broadcast(roomId, sessionId, text);
        }, 1500);
      }
    }
  }
  return {
    loadSocketUser,
    loadRoom,
    isHost,
    close,
    recordChat,
    resetInactivityTimer,
    toggleVote,
    persistAiMessage,
    addReaction: repo.addReaction,
    removeReaction: repo.removeReaction,
    ai,
  };
}
export type RealtimeService = ReturnType<typeof createRealtimeService>;
