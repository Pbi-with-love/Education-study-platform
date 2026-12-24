import type {
  ChatMessage,
  LiveParticipant,
  PomodoroCycleType,
  PomodoroState,
  ReactionType,
  Room,
  RoomPhase,
  RoomSnapshot,
} from '@nexus/contracts';
import type { ReactionItem } from '../types';
import { getMemberRemovedMessage, ROOM_MESSAGES } from './messages';

export type ConnectionState = 'idle' | 'joining' | 'live' | 'reconnecting';

export interface RoomMessage extends ChatMessage {
  reactions: ReactionItem[];
}

export type QueuedRoomEvent =
  | { type: 'EVENT_PARTICIPANT_JOINED'; payload: { roomId: string; participant: LiveParticipant } }
  | { type: 'EVENT_PARTICIPANT_UPDATED'; payload: { roomId: string; participant: LiveParticipant } }
  | { type: 'EVENT_PARTICIPANT_LEFT'; payload: { roomId: string; userId: string } }
  | { type: 'EVENT_PHASE_CHANGED'; payload: { roomId: string; phase: RoomPhase } }
  | { type: 'EVENT_CONTROLLER_CHANGED'; payload: { roomId: string; controllerUserId: string | null } }
  | { type: 'EVENT_POMODORO_SYNC'; payload: PomodoroState }
  | { type: 'EVENT_POMODORO_ENDED'; payload: { roomId: string; cycleType?: PomodoroCycleType } }
  | {
      type: 'EVENT_CHAT_NEW';
      payload: ChatMessage & { roomId: string; sessionId: string; messageType: 'text' };
    }
  | {
      type: 'EVENT_REACTION_NEW';
      payload: {
        roomId: string;
        messageId: string;
        reaction: ReactionType;
        userId: string;
        username: string;
      };
    }
  | {
      type: 'EVENT_REACTION_REMOVED';
      payload: {
        roomId: string;
        messageId: string;
        reaction: ReactionType;
        userId: string;
      };
    };

export type RoomAction =
  | {
      type: 'STAY_START';
      room: Room;
      sessionId: string;
      myUserId: string;
      isLurking: boolean;
      initialMessages?: ChatMessage[];
    }
  | { type: 'JOIN_ATTEMPT_START' }
  | { type: 'CONNECTION_DROPPED' }
  | { type: 'SNAPSHOT_APPLIED'; snapshot: RoomSnapshot; receivedAt: number }
  | {
      type: 'EVENT_ROOM_CLOSED';
      payload: { roomId: string; closedByUserId: string; message: string };
    }
  | {
      type: 'EVENT_MEMBER_REMOVED';
      payload: { roomId: string; userId: string; reason: 'kicked' | 'banned' };
    }
  | { type: 'STAY_ENDED'; statusText?: string }
  | { type: 'SET_STATUS_TEXT'; statusText: string }
  | QueuedRoomEvent;

export interface RoomState {
  room: Room | null;
  sessionId: string | null;
  myUserId: string | null;
  connection: ConnectionState;
  isLurking: boolean;
  phase: RoomPhase;
  timer: PomodoroState | null;
  clockOffsetMs: number;
  participants: LiveParticipant[];
  messages: RoomMessage[];
  controllerUserId: string | null;
  statusText: string;
  eventQueue: QueuedRoomEvent[];
  endedReason: { kind: 'closed' | 'removed'; message: string } | null;
}

export const initialRoomState: RoomState = {
  room: null,
  sessionId: null,
  myUserId: null,
  connection: 'idle',
  isLurking: false,
  phase: 'PROBLEM',
  timer: null,
  clockOffsetMs: 0,
  participants: [],
  messages: [],
  controllerUserId: null,
  statusText: ROOM_MESSAGES.DEFAULT_LOBBY,
  eventQueue: [],
  endedReason: null,
};

function dedupeParticipants(list: LiveParticipant[]): LiveParticipant[] {
  const byUser = new Map<string, LiveParticipant>();
  for (const p of list) {
    byUser.set(p.userId, p);
  }
  return Array.from(byUser.values());
}

function normalizeReactions(
  reactions: { reaction: string; userId: string; username: string }[] | undefined,
): ReactionItem[] {
  if (!reactions || reactions.length === 0) return [];
  const seen = new Set<string>();
  const out: ReactionItem[] = [];
  for (const r of reactions) {
    const key = `${r.userId}:${r.reaction}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ reaction: r.reaction as ReactionType, userId: r.userId, username: r.username });
    }
  }
  return out;
}

function normalizeSnapshotMessages(raw: RoomSnapshot['messages']): RoomMessage[] {
  const seen = new Set<string>();
  const out: RoomMessage[] = [];
  for (const m of raw) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push({ ...m, reactions: normalizeReactions(m.reactions) });
  }
  return out;
}

function mergeMessages(
  existing: RoomMessage[],
  incoming: RoomMessage[],
  isReconnect: boolean,
): RoomMessage[] {
  if (incoming.length === 0) {
    return existing;
  }

  const incomingIds = new Set(incoming.map((m) => m.id));
  const existingIds = new Set(existing.map((m) => m.id));
  const hasOverlap = incoming.some((m) => existingIds.has(m.id));

  if (incoming.length >= 50 && !hasOverlap) {
    return incoming;
  }

  if (!isReconnect) {
    // First join: preserve initial HTTP join messages while incorporating snapshot updates/additions
    const incomingById = new Map(incoming.map((m) => [m.id, m]));
    const updatedExisting: RoomMessage[] = existing.map((m) => incomingById.get(m.id) ?? m);
    const extraIncoming = incoming.filter((m) => !existingIds.has(m.id));
    if (extraIncoming.length === 0) {
      return updatedExisting;
    }
    const lastExistingTime = updatedExisting[updatedExisting.length - 1]?.createdAt;
    const olderExtra = lastExistingTime
      ? extraIncoming.filter((m) => m.createdAt < lastExistingTime)
      : [];
    const newerExtra = lastExistingTime
      ? extraIncoming.filter((m) => m.createdAt >= lastExistingTime)
      : extraIncoming;
    return [...olderExtra, ...updatedExisting, ...newerExtra];
  }

  if (hasOverlap) {
    const firstOverlapIdx = existing.findIndex((m) => incomingIds.has(m.id));
    const older = existing
      .slice(0, firstOverlapIdx)
      .filter((m) => !incomingIds.has(m.id));
    return [...older, ...incoming];
  }

  // No overlap and fewer than 50 messages: keep local messages older than snapshot's first message
  const firstSnapTime = incoming[0].createdAt;
  const older = existing.filter(
    (m) => !incomingIds.has(m.id) && m.createdAt <= firstSnapTime,
  );
  return [...older, ...incoming];
}

function applyLiveEvent(state: RoomState, action: QueuedRoomEvent): RoomState {
  if (!state.room || action.payload.roomId !== state.room.id) {
    return state;
  }

  switch (action.type) {
    case 'EVENT_PARTICIPANT_JOINED': {
      const p = action.payload.participant;
      const idx = state.participants.findIndex((c) => c.userId === p.userId);
      const participants =
        idx >= 0
          ? state.participants.map((c, i) => (i === idx ? p : c))
          : [...state.participants, p];
      const statusText =
        p.userId !== state.myUserId
          ? `${p.displayName || p.username} joined the room.`
          : state.statusText;
      return { ...state, participants, statusText };
    }

    case 'EVENT_PARTICIPANT_UPDATED': {
      const p = action.payload.participant;
      const idx = state.participants.findIndex((c) => c.userId === p.userId);
      if (idx < 0 && !p.connected) {
        return state;
      }
      const participants =
        idx >= 0
          ? state.participants.map((c, i) => (i === idx ? p : c))
          : [...state.participants, p];
      return { ...state, participants };
    }

    case 'EVENT_PARTICIPANT_LEFT': {
      const participants = state.participants.filter((c) => c.userId !== action.payload.userId);
      return { ...state, participants };
    }

    case 'EVENT_PHASE_CHANGED': {
      return {
        ...state,
        phase: action.payload.phase,
        statusText: `Phase changed to ${action.payload.phase}.`,
      };
    }

    case 'EVENT_CONTROLLER_CHANGED': {
      return { ...state, controllerUserId: action.payload.controllerUserId };
    }

    case 'EVENT_POMODORO_SYNC': {
      return { ...state, timer: action.payload };
    }

    case 'EVENT_POMODORO_ENDED': {
      return { ...state, timer: null, statusText: 'Pomodoro session ended.' };
    }

    case 'EVENT_CHAT_NEW': {
      if (state.messages.some((m) => m.id === action.payload.id)) {
        return state;
      }
      return {
        ...state,
        messages: [...state.messages, { ...action.payload, reactions: [] }],
      };
    }

    case 'EVENT_REACTION_NEW': {
      const { messageId, reaction, userId, username } = action.payload;
      let changed = false;
      const messages = state.messages.map((m) => {
        if (m.id !== messageId) return m;
        if (m.reactions.some((r) => r.userId === userId && r.reaction === reaction)) {
          return m;
        }
        changed = true;
        return { ...m, reactions: [...m.reactions, { reaction, userId, username }] };
      });
      return changed ? { ...state, messages } : state;
    }

    case 'EVENT_REACTION_REMOVED': {
      const { messageId, reaction, userId } = action.payload;
      let changed = false;
      const messages = state.messages.map((m) => {
        if (m.id !== messageId) return m;
        const next = m.reactions.filter(
          (r) => !(r.userId === userId && r.reaction === reaction),
        );
        if (next.length === m.reactions.length) return m;
        changed = true;
        return { ...m, reactions: next };
      });
      return changed ? { ...state, messages } : state;
    }
  }
}

export function roomReducer(state: RoomState, action: RoomAction): RoomState {
  switch (action.type) {
    case 'STAY_START': {
      return {
        ...initialRoomState,
        room: action.room,
        sessionId: action.sessionId,
        myUserId: action.myUserId,
        connection: 'joining',
        isLurking: action.isLurking,
        messages: (action.initialMessages ?? []).map((m) => ({ ...m, reactions: [] })),
      };
    }

    case 'JOIN_ATTEMPT_START': {
      if (!state.room) return state;
      return { ...state, eventQueue: [] };
    }

    case 'CONNECTION_DROPPED': {
      if (!state.room) return state;
      return { ...state, connection: 'reconnecting', eventQueue: [] };
    }

    case 'SNAPSHOT_APPLIED': {
      const { snapshot, receivedAt } = action;
      if (!state.room || snapshot.roomId !== state.room.id) {
        return state;
      }

      const wasReconnecting = state.connection === 'reconnecting';
      const sessionChanged = Boolean(
        wasReconnecting &&
          state.sessionId &&
          snapshot.sessionId &&
          snapshot.sessionId !== state.sessionId,
      );
      const statusText = wasReconnecting
        ? sessionChanged
          ? ROOM_MESSAGES.BACK_NEW_SESSION
          : ROOM_MESSAGES.BACK_SAME_SESSION
        : ROOM_MESSAGES.CONNECTED_LIVE;

      const incomingMessages = normalizeSnapshotMessages(snapshot.messages);
      const mergedMessages = mergeMessages(state.messages, incomingMessages, wasReconnecting);

      let next: RoomState = {
        ...state,
        sessionId: snapshot.sessionId ?? state.sessionId,
        connection: 'live',
        isLurking: snapshot.isLurker,
        phase: snapshot.phase,
        timer: snapshot.timer,
        clockOffsetMs: snapshot.serverTime - receivedAt,
        participants: dedupeParticipants(snapshot.participants),
        messages: mergedMessages,
        controllerUserId: snapshot.controllerUserId,
        statusText,
        eventQueue: [],
      };

      for (const queued of state.eventQueue) {
        next = applyLiveEvent(next, queued);
      }
      return next;
    }

    case 'EVENT_ROOM_CLOSED': {
      if (!state.room || action.payload.roomId !== state.room.id) {
        return state;
      }
      const message = action.payload.message || 'The room has been closed by the host.';
      return {
        ...initialRoomState,
        statusText: message,
        endedReason: { kind: 'closed', message },
      };
    }

    case 'EVENT_MEMBER_REMOVED': {
      if (!state.room || action.payload.roomId !== state.room.id) {
        return state;
      }
      if (action.payload.userId && state.myUserId && action.payload.userId !== state.myUserId) {
        return state;
      }
      const message = getMemberRemovedMessage(action.payload.reason);
      return {
        ...initialRoomState,
        statusText: message,
        endedReason: { kind: 'removed', message },
      };
    }

    case 'STAY_ENDED': {
      return {
        ...initialRoomState,
        statusText: action.statusText ?? ROOM_MESSAGES.DEFAULT_LOBBY,
      };
    }

    case 'SET_STATUS_TEXT': {
      return { ...state, statusText: action.statusText };
    }

    default: {
      if (!state.room || action.payload.roomId !== state.room.id) {
        return state;
      }
      if (state.connection !== 'live') {
        return { ...state, eventQueue: [...state.eventQueue, action] };
      }
      return applyLiveEvent(state, action);
    }
  }
}

export function selectMe(state: RoomState): LiveParticipant | null {
  if (!state.myUserId) return null;
  return state.participants.find((p) => p.userId === state.myUserId) ?? null;
}

export function selectOthers(state: RoomState): LiveParticipant[] {
  if (!state.myUserId) return state.participants;
  return state.participants.filter((p) => p.userId !== state.myUserId);
}

export function selectCanControl(state: RoomState): boolean {
  return Boolean(state.myUserId && state.controllerUserId === state.myUserId);
}

export function selectIsHost(state: RoomState): boolean {
  return Boolean(state.room && state.myUserId && state.room.hostUserId === state.myUserId);
}

export function selectVisibleCount(state: RoomState): number {
  return (state.isLurking ? 0 : 1) + selectOthers(state).length;
}

export function selectConnectedCount(state: RoomState): number {
  const connectedOthers = selectOthers(state).filter((p) => p.connected).length;
  if (state.isLurking) return connectedOthers;
  const me = selectMe(state);
  const selfConnected = me ? me.connected : state.connection === 'live';
  return connectedOthers + (selfConnected ? 1 : 0);
}

export function formatCountdown(
  timer: PomodoroState | null,
  nowMs: number,
  clockOffsetMs: number,
): string {
  if (!timer) return '00:00';
  let ms: number;
  if (timer.status === 'paused') {
    ms = Math.max(0, timer.remainingMs ?? 0);
  } else {
    ms = Math.max(0, (timer.endsAt ?? 0) - (nowMs + clockOffsetMs));
  }
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}
