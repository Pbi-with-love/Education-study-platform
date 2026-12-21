import type { Recent } from '../ai/index.ts';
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
export interface Question {
  id: string;
  body: string;
  isAnonymous: boolean;
  senderUserId: string;
  senderName: string;
  voteCount: number;
  voters: Set<string>;
  createdAt: string;
}
type Timer = ReturnType<typeof setTimeout> | null;
interface Meta {
  phase: string;
  roomTitle: string;
  pomodoro: null | {
    cycleId: string | null;
    cycleType: string;
    endsAt: number | null;
    status: 'running' | 'paused';
    remainingMs: number | null;
    timeoutId: Timer;
  };
  questions: Question[];
  lastActivityAt: number;
  inactivityTimeoutId: Timer;
  coldStartTimeoutId: Timer;
  messageCount: number;
}
export function createRoomStore() {
  // In-memory room state
  const roomPresence = new Map<string, Map<string, Participant>>(); // roomId -> Map<socketId, participant>
  const roomLurkers = new Map<string, Set<string>>(); // roomId -> Set<socketId>
  const roomMeta = new Map<string, Meta>(); // roomId -> meta object
  // Per-room recent messages buffer for AI context
  const roomRecentMessages = new Map<string, Recent[]>(); // roomId -> Array<{senderName, body}>

  function getOrCreateMeta(roomId: string, roomTitle = '') {
    if (!roomMeta.has(roomId)) {
      roomMeta.set(roomId, {
        phase: 'PROBLEM',
        roomTitle,
        pomodoro: null,
        questions: [],
        lastActivityAt: Date.now(),
        inactivityTimeoutId: null,
        coldStartTimeoutId: null,
        messageCount: 0,
      });
    }
    return roomMeta.get(roomId)!;
  }

  function getRecentMessages(roomId: string) {
    if (!roomRecentMessages.has(roomId)) {
      roomRecentMessages.set(roomId, []);
    }
    return roomRecentMessages.get(roomId)!;
  }

  function addRecentMessage(roomId: string, senderName: string, body: string) {
    const msgs = getRecentMessages(roomId);
    msgs.push({ senderName, body });
    if (msgs.length > 20) msgs.splice(0, msgs.length - 20);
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
    if (meta) {
      if (meta.inactivityTimeoutId) clearTimeout(meta.inactivityTimeoutId);
      if (meta.coldStartTimeoutId) clearTimeout(meta.coldStartTimeoutId);
      if (meta.pomodoro?.timeoutId) clearTimeout(meta.pomodoro.timeoutId);
    }
    roomPresence.delete(roomId);
    roomMeta.delete(roomId);
    roomLurkers.delete(roomId);
    roomRecentMessages.delete(roomId);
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
    getRecentMessages,
    addRecentMessage,
    getRoomState,
    mapParticipant,
    cleanupRoom,
    getPomodoroSyncPayload,
  };
}
export type RoomStore = ReturnType<typeof createRoomStore>;
