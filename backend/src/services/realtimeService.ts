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

  async function isActive(roomId: string) {
    return (await loadRoom(roomId))?.status === 'active';
  }

  async function isHost(roomId: string, userId: string) {
    const room = await loadRoom(roomId);
    return Boolean(room && room.host_user_id === userId);
  }
  async function close(roomId: string) {
    await repo.archive(roomId);
    await repo.endSessions(roomId);
    await repo.leaveAll(roomId);
  }
  return {
    loadSocketUser,
    isActive,
    isHost,
    close,
    recordChat: repo.persistChat,
    addReaction: repo.addReaction,
    removeReaction: repo.removeReaction,
  };
}
export type RealtimeService = ReturnType<typeof createRealtimeService>;
