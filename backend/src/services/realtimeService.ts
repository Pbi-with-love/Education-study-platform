import type { RealtimeRepository } from '../repositories/realtimeRepository.ts';
export function createRealtimeService({ repo }: { repo: RealtimeRepository }) {
  async function loadSocketUser(userId: string) {
    const result = await repo.socketUser(userId);
    return result.rows[0] || null;
  }

  async function loadRoom(roomId: string) {
    const result = await repo.room(roomId);
    return result.rows[0] || null;
  }

  async function isHost(roomId: string, userId: string) {
    const room = await loadRoom(roomId);
    return Boolean(room && room.host_user_id === userId);
  }
  async function close(roomId: string) {
    await repo.archive(roomId);
    await repo.endSessions(roomId);
  }
  function recordChat(roomId: string, sessionId: string, userId: string, trimmedBody: string) {
    repo
      .persistChat(roomId, sessionId, userId, trimmedBody)
      .catch((err) => console.error('[chat:send] DB persist error:', err.message));
  }
  return {
    loadSocketUser,
    isHost,
    close,
    recordChat,
    addReaction: repo.addReaction,
    removeReaction: repo.removeReaction,
  };
}
export type RealtimeService = ReturnType<typeof createRealtimeService>;
