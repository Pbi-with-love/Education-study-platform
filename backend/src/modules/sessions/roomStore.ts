import type { PomodoroState, RoomPhase } from '@nexus/contracts';

interface Meta {
  phase: RoomPhase;
  pomodoro:
    | null
    | (Omit<PomodoroState, 'roomId'> & {
        cycleId: string | null;
        timeoutId: NodeJS.Timeout | null;
      });
}
export function createRoomStore() {
  const roomMeta = new Map<string, Meta>(); // roomId -> meta object

  function getOrCreateMeta(roomId: string) {
    if (!roomMeta.has(roomId)) {
      roomMeta.set(roomId, {
        phase: 'PROBLEM',
        pomodoro: null,
      });
    }
    return roomMeta.get(roomId)!;
  }

  function cleanupRoom(roomId: string) {
    const meta = roomMeta.get(roomId);
    if (meta?.pomodoro?.timeoutId) clearTimeout(meta.pomodoro.timeoutId);
    roomMeta.delete(roomId);
  }

  function getPomodoroSyncPayload(roomId: string) {
    const meta = roomMeta.get(roomId);
    if (!meta?.pomodoro) return null;

    const p = meta.pomodoro;
    return {
      roomId,
      cycleType: p.cycleType,
      endsAt: p.endsAt,
      status: p.status,
      remainingMs: p.remainingMs,
    };
  }

  return {
    roomMeta,
    getOrCreateMeta,
    cleanupRoom,
    getPomodoroSyncPayload,
  };
}
export type RoomStore = ReturnType<typeof createRoomStore>;
