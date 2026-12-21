export interface Participant {
  socketId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  headline: string | null;
  level: number;
  isMicOn: boolean;
  isCameraOn: boolean;
  isScreenSharing: boolean;
  status: string;
}
interface Meta {
  phase: string;
  pomodoro: null | {
    cycleId: string | null;
    cycleType: string;
    endsAt: number | null;
    status: 'running' | 'paused';
    remainingMs: number | null;
    timeoutId: NodeJS.Timeout | null;
  };
}
export function createRoomStore() {
  // In-memory room state
  const roomPresence = new Map<string, Map<string, Participant>>(); // roomId -> Map<socketId, participant>
  const roomLurkers = new Map<string, Set<string>>(); // roomId -> Set<socketId>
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

  function getRoomState(roomId: string) {
    if (!roomPresence.has(roomId)) {
      roomPresence.set(roomId, new Map());
    }
    return roomPresence.get(roomId)!;
  }

  function mapParticipant(member: Participant) {
    return {
      socketId: member.socketId,
      userId: member.userId,
      username: member.username,
      displayName: member.displayName,
      avatarUrl: member.avatarUrl,
      headline: member.headline,
      level: member.level,
      isMicOn: member.isMicOn,
      isCameraOn: member.isCameraOn,
      isScreenSharing: member.isScreenSharing,
      status: member.status || 'reading',
    };
  }

  function cleanupRoom(roomId: string) {
    const meta = roomMeta.get(roomId);
    if (meta?.pomodoro?.timeoutId) clearTimeout(meta.pomodoro.timeoutId);
    roomPresence.delete(roomId);
    roomMeta.delete(roomId);
    roomLurkers.delete(roomId);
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
    roomPresence,
    roomLurkers,
    roomMeta,
    getOrCreateMeta,
    getRoomState,
    mapParticipant,
    cleanupRoom,
    getPomodoroSyncPayload,
  };
}
export type RoomStore = ReturnType<typeof createRoomStore>;
