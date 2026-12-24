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

export interface OutboxMessage {
  localId: string;
  body: string;
  state: 'sending' | 'failed';
  reason?: string;
}

export interface RoomMessage extends ChatMessage {
  reactions: ReactionItem[];
}

type QueuedRoomEvent =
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
      sessionId: string | null;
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
  | { type: 'OUTBOX_ENQUEUE'; localId: string; body: string }
  | { type: 'OUTBOX_ACK_OK'; localId: string; message?: ChatMessage }
  | { type: 'OUTBOX_ACK_FAIL'; localId: string; reason: string; unconfirmed?: boolean }
  | { type: 'OUTBOX_RETRY'; oldLocalId: string; newLocalId: string }
  | { type: 'OUTBOX_DELETE'; localId: string }
  | QueuedRoomEvent;

export interface RoomState {
  room: Room | null;
  sessionId: string | null;
  myUserId: string | null;
  connection: ConnectionState;
  isLurking: boolean;
  phase: RoomPhase | null;
  timer: PomodoroState | null;
  clockOffsetMs: number;
  participants: LiveParticipant[];
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  knownMessageIdsBeforeDrop: string[];
  unconfirmedOutboxIds: string[];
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
  outbox: [],
  knownMessageIdsBeforeDrop: [],
  unconfirmedOutboxIds: [],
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

function consumeMatchingPendingOutbox(
  outbox: OutboxMessage[],
  unconfirmedOutboxIds: string[],
  incoming: Pick<ChatMessage, 'body' | 'senderUserId'>,
  myUserId: string | null,
): { outbox: OutboxMessage[]; unconfirmedOutboxIds: string[] } {
  if (!myUserId || incoming.senderUserId !== myUserId) {
    return { outbox, unconfirmedOutboxIds };
  }
  const unconfirmedSet = new Set(unconfirmedOutboxIds);
  let idx = outbox.findIndex((item) => item.state === 'sending' && item.body === incoming.body);
  if (idx < 0) {
    idx = outbox.findIndex(
      (item) =>
        item.state === 'failed' &&
        unconfirmedSet.has(item.localId) &&
        item.body === incoming.body,
    );
  }
  if (idx < 0) {
    return { outbox, unconfirmedOutboxIds };
  }
  const removedId = outbox[idx].localId;
  return {
    outbox: [...outbox.slice(0, idx), ...outbox.slice(idx + 1)],
    unconfirmedOutboxIds: unconfirmedSet.has(removedId)
      ? unconfirmedOutboxIds.filter((id) => id !== removedId)
      : unconfirmedOutboxIds,
  };
}

function reconcileOutboxOnSnapshot(
  outbox: OutboxMessage[],
  unconfirmedOutboxIds: string[],
  snapshotMessages: RoomSnapshot['messages'],
  knownIdsBeforeDrop: string[],
  myUserId: string | null,
): { outbox: OutboxMessage[]; unconfirmedOutboxIds: string[] } {
  const knownIds = new Set(knownIdsBeforeDrop);
  const newCountsByBody = new Map<string, number>();
  if (myUserId) {
    for (const msg of snapshotMessages) {
      if (msg.senderUserId === myUserId && !knownIds.has(msg.id)) {
        newCountsByBody.set(msg.body, (newCountsByBody.get(msg.body) ?? 0) + 1);
      }
    }
  }

  const unconfirmedSet = new Set(unconfirmedOutboxIds);
  const resolved: (OutboxMessage | null)[] = new Array(outbox.length).fill(null);
  const nextUnconfirmed = new Set<string>();

  // Pass 1: match 'sending' items first (oldest first)
  for (let i = 0; i < outbox.length; i++) {
    const item = outbox[i];
    if (item.state !== 'sending') continue;
    const count = newCountsByBody.get(item.body) ?? 0;
    if (count > 0) {
      newCountsByBody.set(item.body, count - 1);
    } else {
      resolved[i] = {
        ...item,
        state: 'failed',
        reason: ROOM_MESSAGES.UNCONFIRMED_MESSAGE,
      };
      nextUnconfirmed.add(item.localId);
    }
  }

  // Pass 2: match failed unconfirmed items (oldest first); refused items are never matched
  for (let i = 0; i < outbox.length; i++) {
    const item = outbox[i];
    if (item.state !== 'failed') continue;
    if (unconfirmedSet.has(item.localId)) {
      const count = newCountsByBody.get(item.body) ?? 0;
      if (count > 0) {
        newCountsByBody.set(item.body, count - 1);
      } else {
        resolved[i] = item;
        nextUnconfirmed.add(item.localId);
      }
    } else {
      resolved[i] = item;
    }
  }

  return {
    outbox: resolved.filter((item): item is OutboxMessage => item !== null),
    unconfirmedOutboxIds: Array.from(nextUnconfirmed),
  };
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
      const matched = consumeMatchingPendingOutbox(
        state.outbox,
        state.unconfirmedOutboxIds,
        action.payload,
        state.myUserId,
      );
      return {
        ...state,
        messages: [...state.messages, { ...action.payload, reactions: [] }],
        outbox: matched.outbox,
        unconfirmedOutboxIds: matched.unconfirmedOutboxIds,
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
      return {
        ...state,
        connection: 'reconnecting',
        eventQueue: [],
        knownMessageIdsBeforeDrop:
          state.connection === 'reconnecting'
            ? state.knownMessageIdsBeforeDrop
            : state.messages.map((m) => m.id),
      };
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
      const reconciled = wasReconnecting
        ? reconcileOutboxOnSnapshot(
            state.outbox,
            state.unconfirmedOutboxIds,
            snapshot.messages,
            state.knownMessageIdsBeforeDrop,
            state.myUserId,
          )
        : { outbox: state.outbox, unconfirmedOutboxIds: state.unconfirmedOutboxIds };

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
        outbox: reconciled.outbox,
        knownMessageIdsBeforeDrop: [],
        unconfirmedOutboxIds: reconciled.unconfirmedOutboxIds,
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

    case 'OUTBOX_ENQUEUE': {
      if (!state.room) return state;
      return {
        ...state,
        outbox: [
          ...state.outbox,
          { localId: action.localId, body: action.body, state: 'sending' },
        ],
      };
    }

    case 'OUTBOX_ACK_OK': {
      if (!state.room) return state;
      const outbox = state.outbox.filter((item) => item.localId !== action.localId);
      const unconfirmedOutboxIds = state.unconfirmedOutboxIds.filter((id) => id !== action.localId);
      if (
        action.message &&
        !state.messages.some((m) => m.id === action.message?.id)
      ) {
        return {
          ...state,
          outbox,
          unconfirmedOutboxIds,
          messages: [...state.messages, { ...action.message, reactions: [] }],
        };
      }
      return { ...state, outbox, unconfirmedOutboxIds };
    }

    case 'OUTBOX_ACK_FAIL': {
      if (!state.room) return state;
      let changed = false;
      const outbox = state.outbox.map((item) => {
        if (item.localId === action.localId && item.state === 'sending') {
          changed = true;
          return { ...item, state: 'failed' as const, reason: action.reason };
        }
        return item;
      });
      if (!changed) return state;
      const unconfirmedOutboxIds = action.unconfirmed
        ? [...state.unconfirmedOutboxIds, action.localId]
        : state.unconfirmedOutboxIds;
      return { ...state, outbox, unconfirmedOutboxIds };
    }

    case 'OUTBOX_RETRY': {
      if (!state.room) return state;
      const idx = state.outbox.findIndex(
        (item) => item.localId === action.oldLocalId && item.state === 'failed',
      );
      if (idx < 0) return state;
      const item = state.outbox[idx];
      const rest = [...state.outbox.slice(0, idx), ...state.outbox.slice(idx + 1)];
      return {
        ...state,
        outbox: [...rest, { localId: action.newLocalId, body: item.body, state: 'sending' }],
        unconfirmedOutboxIds: state.unconfirmedOutboxIds.filter((id) => id !== action.oldLocalId),
      };
    }

    case 'OUTBOX_DELETE': {
      if (!state.room) return state;
      const outbox = state.outbox.filter((item) => item.localId !== action.localId);
      if (outbox.length === state.outbox.length) return state;
      return {
        ...state,
        outbox,
        unconfirmedOutboxIds: state.unconfirmedOutboxIds.filter((id) => id !== action.localId),
      };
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

export function selectChatLocked(state: RoomState): boolean {
  return state.phase === 'PROBLEM' && !state.isLurking;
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
