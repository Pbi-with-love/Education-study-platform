import type {
  ChatMessage,
  ErrorCode,
  Goal,
  MediaCallCount,
  NewChatMessage,
  PomodoroCycleType,
  PomodoroState,
  Question,
  ReactionType,
  Room,
  RoomPhase,
  RoomSnapshot,
  RoomSeating,
} from '@nexus/contracts';
import { PHASE_DESCRIPTIONS, PHASE_NAMES } from '../constants';
import type { LiveParticipantWithPresence, ReactionItem } from '../types';
import { insertSent, mergeOlder, replaceBefore } from '../../chat';
import { getMemberRemovedMessage, ROOM_MESSAGES } from './messages';
import { myRole as computeMyRole, type Role } from './moderation';
import { isChatLocked } from './rhythm';

export type ConnectionState = 'idle' | 'joining' | 'live' | 'reconnecting';

export interface OutboxMessage {
  clientMessageId: string;
  body: string;
  questionId?: string | null;
  mentionIds?: string[];
  state: 'sending' | 'failed';
  reason?: string;
  code?: ErrorCode;
  hidden?: boolean;
}

export interface RoomMessage extends ChatMessage {
  reactions: ReactionItem[];
}

type QueuedRoomEvent =
  | { type: 'EVENT_PARTICIPANT_JOINED'; payload: { roomId: string; participant: LiveParticipantWithPresence } }
  | { type: 'EVENT_PARTICIPANT_UPDATED'; payload: { roomId: string; participant: LiveParticipantWithPresence } }
  | { type: 'EVENT_PARTICIPANT_LEFT'; payload: { roomId: string; userId: string } }
  | { type: 'EVENT_PHASE_CHANGED'; payload: { roomId: string; phase: RoomPhase } }
  | { type: 'EVENT_CONTROLLER_CHANGED'; payload: { roomId: string; controllerUserId: string | null } }
  | { type: 'EVENT_POMODORO_SYNC'; payload: PomodoroState }
  | { type: 'EVENT_POMODORO_ENDED'; payload: { roomId: string; cycleType?: PomodoroCycleType } }
  | {
      type: 'EVENT_CHAT_NEW';
      payload: Omit<NewChatMessage, 'clientMessageId'> & { clientMessageId?: string | null };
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
    }
  | { type: 'EVENT_GOAL_UPDATED'; payload: { roomId: string; userId: string; goals: Goal[] } }
  | { type: 'EVENT_QUESTION_UPDATED'; payload: { roomId: string; question: Question } }
  | {
      type: 'EVENT_QUESTION_MINE';
      payload: { roomId: string; askedIds: string[]; votedIds: string[] };
    }
  | { type: 'EVENT_SESSION_ENDED'; payload: { roomId: string; sessionId: string } }
  | { type: 'EVENT_VIEWERS'; payload: { roomId: string; count: number } }
  | {
      type: 'EVENT_PREVIEW';
      payload: { roomId: string; enabled: boolean; revision: number; pending: boolean };
    }
  | {
      type: 'EVENT_WATCHERS';
      payload: {
        roomId: string;
        revision: number;
        watchers: { userId: string; displayName: string }[];
      };
    }
  | { type: 'EVENT_MESSAGE_DELETED'; payload: { roomId: string; messageId: string } }
  | { type: 'EVENT_QUESTION_DELETED'; payload: { roomId: string; questionId: string } }
  | { type: 'EVENT_AUTHORS_CLEARED'; payload: { roomId: string; messageIds: string[] } }
  | { type: 'EVENT_MEDIA_CALL_COUNT'; payload: MediaCallCount };

export type RoomAction =
  | {
      type: 'STAY_START';
      room: Room;
      sessionId: string | null;
      myUserId: string;
      isLurking: boolean;
      isAdminVisit?: boolean;
      initialMessages?: ChatMessage[];
    }
  | { type: 'JOIN_ATTEMPT_START' }
  | { type: 'CONNECTION_DROPPED' }
  | { type: 'SEATING_REPLACED'; seating: RoomSeating }
  | { type: 'SNAPSHOT_APPLIED'; snapshot: RoomSnapshot; receivedAt: number; socketId?: string }
  | { type: 'ANNOUNCE'; text: string }
  | {
      type: 'EVENT_ROOM_CLOSED';
      payload: { roomId: string; closedByUserId: string | null; message: string };
    }
  | {
      type: 'EVENT_MEMBER_REMOVED';
      payload: { roomId: string; userId: string; reason: 'kicked' | 'banned' | 'left_group' };
    }
  | { type: 'STAY_ENDED'; statusText?: string }
  | {
      type: 'OUTBOX_ENQUEUE';
      clientMessageId: string;
      body: string;
      questionId?: string | null;
      mentionIds?: string[];
    }
  | { type: 'OUTBOX_ACK_OK'; clientMessageId: string; message?: ChatMessage }
  | { type: 'OUTBOX_ACK_FAIL'; clientMessageId: string; reason: string; code?: ErrorCode }
  | { type: 'OUTBOX_RETRY'; clientMessageId: string }
  | { type: 'OUTBOX_DELETE'; clientMessageId: string }
  | { type: 'OLDER_LOAD_START'; before: string }
  | {
      type: 'OLDER_LOAD_OK';
      before: string;
      messages: RoomSnapshot['messages'];
      hasMore: boolean;
    }
  | { type: 'OLDER_LOAD_FAIL'; before: string }
  | { type: 'RETURN_WALK_START' }
  | {
      type: 'RETURN_WALK_DONE';
      snapshotFirstId: string;
      pages: RoomSnapshot['messages'];
      hasMore: boolean;
      failed: boolean;
    }
  | QueuedRoomEvent;

export interface OlderState {
  status: 'idle' | 'loading' | 'failed';
  before: string | null;
}

export interface RoomState {
  room: Room | null;
  groupId: string | null;
  sessionId: string | null;
  myUserId: string | null;
  connection: ConnectionState;
  isLurking: boolean;
  isAdminVisit: boolean;
  phase: RoomPhase | null;
  timer: PomodoroState | null;
  clockOffsetMs: number;
  participants: LiveParticipantWithPresence[];
  seenNames: Record<string, string>;
  goalsByUserId: Record<string, Goal[]>;
  questions: Question[];
  askedIds: string[];
  votedIds: string[];
  messages: RoomMessage[];
  outbox: OutboxMessage[];
  heldMessageIds: string[];
  hasOlder: boolean;
  reachedStart: boolean;
  older: OlderState;
  missedSince: string | null;
  lastOlderAddedCount: number | null;
  controllerUserId: string | null;
  statusText: string;
  seating: RoomSeating | null;
  // What the live region reads: the last few changes, so that two in one moment are both heard.
  statusLog: { id: number; text: string }[];
  viewerCount: number;
  previewEnabled: boolean;
  previewRevision: number;
  previewPending: boolean;
  watchers: { userId: string; displayName: string }[];
  watchersRevision: number;
  inCallCount: number;
  callCountRevision: number | null;
  mySocketId: string | null;
  deletedIds: ReadonlySet<string>;
  clearedAuthorIds: ReadonlySet<string>;
  eventQueue: QueuedRoomEvent[];
  endedReason: { kind: 'closed' | 'removed'; message: string } | null;
}

const EMPTY_DELETED_IDS: ReadonlySet<string> = new Set();
const EMPTY_CLEARED_AUTHOR_IDS: ReadonlySet<string> = new Set();

export const initialRoomState: RoomState = {
  room: null,
  groupId: null,
  sessionId: null,
  myUserId: null,
  connection: 'idle',
  isLurking: false,
  isAdminVisit: false,
  phase: 'PROBLEM',
  timer: null,
  clockOffsetMs: 0,
  participants: [],
  seenNames: {},
  goalsByUserId: {},
  questions: [],
  askedIds: [],
  votedIds: [],
  messages: [],
  outbox: [],
  heldMessageIds: [],
  hasOlder: false,
  reachedStart: false,
  older: { status: 'idle', before: null },
  missedSince: null,
  lastOlderAddedCount: null,
  controllerUserId: null,
  statusText: ROOM_MESSAGES.DEFAULT_LOBBY,
  seating: null,
  statusLog: [],
  viewerCount: 0,
  previewEnabled: true,
  previewRevision: 0,
  previewPending: false,
  watchers: [],
  watchersRevision: 0,
  inCallCount: 0,
  callCountRevision: null,
  mySocketId: null,
  deletedIds: EMPTY_DELETED_IDS,
  clearedAuthorIds: EMPTY_CLEARED_AUTHOR_IDS,
  eventQueue: [],
  endedReason: null,
};

function announce(state: RoomState, text: string): RoomState {
  const id = (state.statusLog.at(-1)?.id ?? 0) + 1;
  return { ...state, statusText: text, statusLog: [...state.statusLog, { id, text }].slice(-5) };
}

export function isNewSessionReturn(state: RoomState, snapshot: RoomSnapshot): boolean {
  return Boolean(
    state.connection === 'reconnecting' &&
      state.sessionId &&
      snapshot.sessionId &&
      snapshot.sessionId !== state.sessionId,
  );
}

function dedupeParticipants(list: LiveParticipantWithPresence[]): LiveParticipantWithPresence[] {
  const byUser = new Map<string, LiveParticipantWithPresence>();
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

function mergeInitialMessages(
  existing: RoomMessage[],
  incoming: RoomMessage[],
): RoomMessage[] {
  if (incoming.length === 0) {
    return existing;
  }

  const existingIds = new Set(existing.map((m) => m.id));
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

function mergeSnapshotOnReconnect(
  existing: RoomMessage[],
  incoming: RoomMessage[],
  currentMissedSince: string | null,
): { messages: RoomMessage[]; hasOlder: boolean; missedSince: string | null } {
  if (incoming.length < 50) {
    return {
      messages: incoming,
      hasOlder: false,
      missedSince: null,
    };
  }

  const incomingIds = new Set(incoming.map((m) => m.id));
  const firstOverlapIdx = existing.findIndex((m) => incomingIds.has(m.id));

  if (firstOverlapIdx >= 0) {
    const olderHeld = existing
      .slice(0, firstOverlapIdx)
      .filter((m) => !incomingIds.has(m.id));
    return {
      messages: [...olderHeld, ...incoming],
      hasOlder: true,
      missedSince: currentMissedSince,
    };
  }

  let nextMissedSince = currentMissedSince;
  if (existing.length > 0) {
    const newestHeldCreatedAt = existing[existing.length - 1].createdAt;
    nextMissedSince =
      currentMissedSince !== null && currentMissedSince <= newestHeldCreatedAt
        ? currentMissedSince
        : newestHeldCreatedAt;
  }

  return {
    messages: incoming,
    hasOlder: true,
    missedSince: nextMissedSince,
  };
}

function settleOutboxByClientId(
  outbox: OutboxMessage[],
  clientMessageId: string | null | undefined,
  senderUserId: string | null,
  myUserId: string | null,
): OutboxMessage[] {
  if (!myUserId || senderUserId !== myUserId || !clientMessageId) {
    return outbox;
  }
  const idx = outbox.findIndex((item) => item.clientMessageId === clientMessageId);
  if (idx < 0) {
    return outbox;
  }
  return [...outbox.slice(0, idx), ...outbox.slice(idx + 1)];
}

function consumeOutboxKeyCount(
  counts: Map<string | null, Map<string, number>>,
  questionId: string | null | undefined,
  body: string,
): boolean {
  const byBody = counts.get(questionId ?? null);
  const count = byBody?.get(body) ?? 0;
  if (!byBody || count <= 0) return false;
  byBody.set(body, count - 1);
  return true;
}

function hideMatchedSendingOutboxOnSnapshot(
  outbox: OutboxMessage[],
  snapshotMessages: RoomSnapshot['messages'],
  heldIdsBeforeDrop: string[],
  myUserId: string | null,
): OutboxMessage[] {
  if (outbox.length === 0) return outbox;

  const heldIds = new Set(heldIdsBeforeDrop);
  const newCountsByKey = new Map<string | null, Map<string, number>>();
  if (myUserId) {
    for (const msg of snapshotMessages) {
      if (msg.senderUserId === myUserId && !heldIds.has(msg.id)) {
        const qKey = msg.questionId ?? null;
        let byBody = newCountsByKey.get(qKey);
        if (!byBody) {
          byBody = new Map<string, number>();
          newCountsByKey.set(qKey, byBody);
        }
        byBody.set(msg.body, (byBody.get(msg.body) ?? 0) + 1);
      }
    }
  }

  return outbox.map((item) => {
    // A hidden entry stays hidden: after a second drop its message is held and matches nothing.
    if (item.state !== 'sending' || item.hidden) return item;
    return consumeOutboxKeyCount(newCountsByKey, item.questionId, item.body)
      ? { ...item, hidden: true }
      : item;
  });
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
      const name = p.displayName || p.username;
      const seenNames = name ? { ...state.seenNames, [p.userId]: name } : state.seenNames;
      const next = { ...state, participants, seenNames };
      const wasHere = state.participants[idx]?.connected;
      return p.userId !== state.myUserId && !wasHere
        ? announce(next, `${p.displayName || p.username} joined the room.`)
        : next;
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
      const name = p.displayName || p.username;
      const seenNames = name ? { ...state.seenNames, [p.userId]: name } : state.seenNames;
      return { ...state, participants, seenNames };
    }

    case 'EVENT_PARTICIPANT_LEFT': {
      const participants = state.participants.filter((c) => c.userId !== action.payload.userId);
      return { ...state, participants };
    }

    case 'EVENT_PHASE_CHANGED': {
      const { phase } = action.payload;
      if (phase === state.phase) return state;
      return announce({ ...state, phase }, `${PHASE_NAMES[phase]}. ${PHASE_DESCRIPTIONS[phase]}`);
    }

    case 'EVENT_CONTROLLER_CHANGED': {
      return { ...state, controllerUserId: action.payload.controllerUserId };
    }

    case 'EVENT_POMODORO_SYNC': {
      return { ...state, timer: action.payload };
    }

    case 'EVENT_POMODORO_ENDED': {
      return { ...state, timer: null };
    }

    case 'EVENT_CHAT_NEW': {
      const nextOutbox = settleOutboxByClientId(
        state.outbox,
        action.payload.clientMessageId,
        action.payload.senderUserId,
        state.myUserId,
      );
      const nextMessages = insertSent(
        state.messages,
        { ...action.payload, reactions: [] },
        state.hasOlder,
      );
      if (nextOutbox === state.outbox && nextMessages === state.messages) {
        return state;
      }
      return {
        ...state,
        messages: nextMessages,
        outbox: nextOutbox,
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

    case 'EVENT_GOAL_UPDATED': {
      const { userId, goals } = action.payload;
      return {
        ...state,
        goalsByUserId: {
          ...state.goalsByUserId,
          [userId]: goals,
        },
      };
    }

    case 'EVENT_QUESTION_UPDATED': {
      const q = action.payload.question;
      const idx = state.questions.findIndex((item) => item.id === q.id);
      const questions =
        idx >= 0
          ? state.questions.map((item, i) => (i === idx ? q : item))
          : [...state.questions, q];
      return { ...state, questions };
    }

    case 'EVENT_QUESTION_MINE': {
      return {
        ...state,
        askedIds: action.payload.askedIds,
        votedIds: action.payload.votedIds,
      };
    }

    case 'EVENT_VIEWERS': {
      return { ...state, viewerCount: action.payload.count };
    }

    case 'EVENT_PREVIEW': {
      const { enabled, revision, pending } = action.payload;
      if (revision < state.previewRevision) return state;
      return {
        ...state,
        previewEnabled: enabled,
        previewRevision: revision,
        previewPending: pending,
      };
    }

    case 'EVENT_WATCHERS': {
      const { revision, watchers } = action.payload;
      if (revision < state.watchersRevision) return state;
      if (!selectIsHost(state)) {
        return state.watchers.length === 0 && state.watchersRevision === revision
          ? state
          : { ...state, watchers: [], watchersRevision: revision };
      }
      return {
        ...state,
        watchers,
        watchersRevision: revision,
      };
    }

    case 'EVENT_SESSION_ENDED': {
      return {
        ...state,
        seating: state.seating?.sessionId === action.payload.sessionId ? null : state.seating,
        goalsByUserId: {},
        questions: [],
        askedIds: [],
        votedIds: [],
      };
    }

    case 'EVENT_MESSAGE_DELETED': {
      const { messageId } = action.payload;
      if (state.deletedIds.has(messageId)) return state;
      const nextDeleted = new Set(state.deletedIds);
      nextDeleted.add(messageId);
      return { ...state, deletedIds: nextDeleted };
    }

    case 'EVENT_QUESTION_DELETED': {
      const { questionId } = action.payload;
      if (state.deletedIds.has(questionId)) return state;
      const nextDeleted = new Set(state.deletedIds);
      nextDeleted.add(questionId);
      return { ...state, deletedIds: nextDeleted };
    }

    case 'EVENT_AUTHORS_CLEARED': {
      const { messageIds } = action.payload;
      let nextCleared: Set<string> | null = null;
      for (const id of messageIds) {
        if (!state.clearedAuthorIds.has(id)) {
          nextCleared ??= new Set(state.clearedAuthorIds);
          nextCleared.add(id);
        }
      }
      return nextCleared ? { ...state, clearedAuthorIds: nextCleared } : state;
    }

    case 'EVENT_MEDIA_CALL_COUNT': {
      const { sessionId, revision, count } = action.payload;
      if (!state.sessionId || sessionId !== state.sessionId) {
        return state;
      }
      if (state.callCountRevision !== null && revision < state.callCountRevision) {
        return state;
      }
      return {
        ...state,
        inCallCount: count,
        callCountRevision: revision,
      };
    }
  }
}

function dropDeleted(state: RoomState): RoomState {
  const { deletedIds } = state;
  if (deletedIds.size === 0) return state;

  let messagesChanged = false;
  const nextMessages: RoomMessage[] = [];
  for (const m of state.messages) {
    if (deletedIds.has(m.id)) {
      messagesChanged = true;
      continue;
    }
    if (m.questionId && deletedIds.has(m.questionId)) {
      messagesChanged = true;
      nextMessages.push({ ...m, questionId: null });
    } else {
      nextMessages.push(m);
    }
  }

  let outboxChanged = false;
  const nextOutbox = state.outbox.map((item) => {
    if (item.questionId && deletedIds.has(item.questionId)) {
      outboxChanged = true;
      return { ...item, questionId: null };
    }
    return item;
  });

  let questionsChanged = false;
  const nextQuestions: Question[] = [];
  for (const q of state.questions) {
    if (deletedIds.has(q.id)) {
      questionsChanged = true;
      continue;
    }
    if (q.acceptedAnswer && deletedIds.has(q.acceptedAnswer.messageId)) {
      questionsChanged = true;
      nextQuestions.push({ ...q, acceptedAnswer: null });
    } else {
      nextQuestions.push(q);
    }
  }

  const nextAskedIds = state.askedIds.filter((id) => !deletedIds.has(id));
  const askedChanged = nextAskedIds.length !== state.askedIds.length;
  const nextVotedIds = state.votedIds.filter((id) => !deletedIds.has(id));
  const votedChanged = nextVotedIds.length !== state.votedIds.length;

  if (!messagesChanged && !outboxChanged && !questionsChanged && !askedChanged && !votedChanged) {
    return state;
  }

  return {
    ...state,
    messages: messagesChanged ? nextMessages : state.messages,
    outbox: outboxChanged ? nextOutbox : state.outbox,
    questions: questionsChanged ? nextQuestions : state.questions,
    askedIds: askedChanged ? nextAskedIds : state.askedIds,
    votedIds: votedChanged ? nextVotedIds : state.votedIds,
  };
}

const DELETED_USER_NAME = 'Deleted user';

function isAuthorCleared(entry: {
  senderUserId: string | null;
  senderName: string | null;
  senderAvatarUrl: string | null;
}): boolean {
  return (
    entry.senderUserId === null &&
    entry.senderName === DELETED_USER_NAME &&
    entry.senderAvatarUrl === null
  );
}

function clearAuthors(state: RoomState): RoomState {
  const { clearedAuthorIds } = state;
  if (clearedAuthorIds.size === 0) return state;

  let messagesChanged = false;
  const nextMessages = state.messages.map((m) => {
    if (!clearedAuthorIds.has(m.id) || isAuthorCleared(m)) {
      return m;
    }
    messagesChanged = true;
    return {
      ...m,
      senderUserId: null,
      senderName: DELETED_USER_NAME,
      senderAvatarUrl: null,
    };
  });

  let questionsChanged = false;
  const nextQuestions = state.questions.map((q) => {
    if (
      !q.acceptedAnswer ||
      !clearedAuthorIds.has(q.acceptedAnswer.messageId) ||
      isAuthorCleared(q.acceptedAnswer)
    ) {
      return q;
    }
    questionsChanged = true;
    return {
      ...q,
      acceptedAnswer: {
        ...q.acceptedAnswer,
        senderUserId: null,
        senderName: DELETED_USER_NAME,
        senderAvatarUrl: null,
      },
    };
  });

  if (!messagesChanged && !questionsChanged) {
    return state;
  }

  return {
    ...state,
    messages: messagesChanged ? nextMessages : state.messages,
    questions: questionsChanged ? nextQuestions : state.questions,
  };
}

function reduce(state: RoomState, action: RoomAction): RoomState {
  switch (action.type) {
    case 'STAY_START': {
      return {
        ...initialRoomState,
        room: action.room,
        sessionId: action.sessionId,
        myUserId: action.myUserId,
        connection: 'joining',
        isLurking: action.isLurking,
        isAdminVisit: Boolean(action.isAdminVisit),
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
        seating: null,
        // Old changes are not read again, nor shown inside the reconnect banner.
        statusLog: [],
        eventQueue: [],
        watchers: [],
        watchersRevision: 0,
        inCallCount: 0,
        callCountRevision: null,
        heldMessageIds:
          state.connection === 'reconnecting'
            ? state.heldMessageIds
            : state.messages.map((m) => m.id),
      };
    }

    case 'SEATING_REPLACED':
      return { ...state, seating: action.seating };

    case 'SNAPSHOT_APPLIED': {
      const { snapshot, receivedAt, socketId } = action;
      if (!state.room || snapshot.roomId !== state.room.id) {
        return state;
      }

      const wasReconnecting = state.connection === 'reconnecting';
      const sessionChanged = isNewSessionReturn(state, snapshot);
      const nextSessionId = snapshot.sessionId ?? state.sessionId;
      const clearCallCount = nextSessionId !== state.sessionId;

      const incomingMessages = normalizeSnapshotMessages(snapshot.messages);
      const reconnectMerge = wasReconnecting
        ? mergeSnapshotOnReconnect(state.messages, incomingMessages, state.missedSince)
        : {
            messages: mergeInitialMessages(state.messages, incomingMessages),
            hasOlder: incomingMessages.length >= 50,
            missedSince: null,
          };
      const nextOutbox = wasReconnecting
        ? hideMatchedSendingOutboxOnSnapshot(
            state.outbox,
            snapshot.messages,
            state.heldMessageIds,
            state.myUserId,
          )
        : state.outbox;

      const goalsByUserId: Record<string, Goal[]> = {};
      for (const entry of snapshot.goals) {
        goalsByUserId[entry.userId] = entry.goals;
      }

      const seenNames: Record<string, string> = sessionChanged ? {} : { ...state.seenNames };
      for (const p of snapshot.participants) {
        const name = p.displayName || p.username;
        if (name) {
          seenNames[p.userId] = name;
        }
      }

      let next: RoomState = {
        ...state,
        groupId: snapshot.groupId ?? null,
        sessionId: nextSessionId,
        connection: 'live',
        isLurking: snapshot.isLurker,
        seating: snapshot.isLurker ? null : snapshot.seating ?? null,
        phase: snapshot.phase,
        timer: snapshot.timer,
        clockOffsetMs: snapshot.serverTime - receivedAt,
        participants: dedupeParticipants(snapshot.participants),
        seenNames,
        goalsByUserId,
        questions: snapshot.questions,
        askedIds: snapshot.myQuestions.askedIds,
        votedIds: snapshot.myQuestions.votedIds,
        messages: reconnectMerge.messages,
        outbox: nextOutbox,
        heldMessageIds: [],
        hasOlder: reconnectMerge.hasOlder,
        reachedStart: false,
        older: { status: 'idle', before: null },
        missedSince: reconnectMerge.missedSince,
        lastOlderAddedCount: null,
        controllerUserId: snapshot.controllerUserId,
        viewerCount: snapshot.viewerCount ?? 0,
        watchers: [],
        watchersRevision: 0,
        inCallCount: clearCallCount ? 0 : state.inCallCount,
        callCountRevision: clearCallCount ? null : state.callCountRevision,
        previewEnabled: snapshot.previewEnabled ?? true,
        previewRevision: snapshot.previewRevision ?? 0,
        previewPending: snapshot.previewPending ?? false,
        mySocketId: socketId ?? state.mySocketId,
        eventQueue: [],
      };
      // A new session is told by a toast (the provider), so the region stays silent about it.
      next = sessionChanged
        ? { ...next, statusText: ROOM_MESSAGES.BACK_NEW_SESSION }
        : announce(
            next,
            wasReconnecting ? ROOM_MESSAGES.BACK_SAME_SESSION : ROOM_MESSAGES.CONNECTED_LIVE,
          );

      let lastStaleEndIdx = -1;
      for (let i = 0; i < state.eventQueue.length; i++) {
        const ev = state.eventQueue[i];
        if (ev.type === 'EVENT_SESSION_ENDED' && ev.payload.sessionId !== snapshot.sessionId) {
          lastStaleEndIdx = i;
        }
      }

      for (let i = 0; i < state.eventQueue.length; i++) {
        const queued = state.eventQueue[i];
        if (
          i <= lastStaleEndIdx &&
          (queued.type === 'EVENT_SESSION_ENDED' ||
            queued.type === 'EVENT_GOAL_UPDATED' ||
            queued.type === 'EVENT_QUESTION_UPDATED' ||
            queued.type === 'EVENT_QUESTION_MINE')
        ) {
          continue;
        }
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

    case 'ANNOUNCE': {
      return state.room ? announce(state, action.text) : state;
    }

    case 'OUTBOX_ENQUEUE': {
      if (!state.room) return state;
      const entry: OutboxMessage = {
        clientMessageId: action.clientMessageId,
        body: action.body,
        state: 'sending',
      };
      if (action.questionId !== undefined) {
        entry.questionId = action.questionId;
      }
      if (action.mentionIds && action.mentionIds.length > 0) {
        entry.mentionIds = action.mentionIds;
      }
      return {
        ...state,
        outbox: [...state.outbox, entry],
      };
    }

    case 'OUTBOX_ACK_OK': {
      if (!state.room) return state;
      const outbox = state.outbox.filter(
        (item) => item.clientMessageId !== action.clientMessageId,
      );
      const messages = action.message
        ? insertSent(state.messages, { ...action.message, reactions: [] }, state.hasOlder)
        : state.messages;
      return { ...state, outbox, messages };
    }

    case 'OUTBOX_ACK_FAIL': {
      if (!state.room) return state;
      let changed = false;
      const outbox = state.outbox.map((item) => {
        if (item.clientMessageId === action.clientMessageId && item.state === 'sending') {
          changed = true;
          const failed: OutboxMessage = {
            clientMessageId: item.clientMessageId,
            body: item.body,
            state: 'failed',
            reason: action.reason,
          };
          if (item.questionId !== undefined) {
            failed.questionId = item.questionId;
          }
          if (item.mentionIds && item.mentionIds.length > 0) {
            failed.mentionIds = item.mentionIds;
          }
          if (action.code !== undefined) {
            failed.code = action.code;
          }
          return failed;
        }
        return item;
      });
      if (!changed) return state;
      return { ...state, outbox };
    }

    case 'OUTBOX_RETRY': {
      if (!state.room) return state;
      const idx = state.outbox.findIndex(
        (item) =>
          item.clientMessageId === action.clientMessageId &&
          item.state === 'failed' &&
          item.code !== 'MESSAGE_NOT_FOUND',
      );
      if (idx < 0) return state;
      const item = state.outbox[idx];
      const retried: OutboxMessage = {
        clientMessageId: item.clientMessageId,
        body: item.body,
        state: 'sending',
      };
      if (item.questionId !== undefined) {
        retried.questionId = item.questionId;
      }
      if (item.mentionIds && item.mentionIds.length > 0) {
        retried.mentionIds = item.mentionIds;
      }
      return {
        ...state,
        outbox: state.outbox.map((entry, i) => (i === idx ? retried : entry)),
      };
    }

    case 'OUTBOX_DELETE': {
      if (!state.room) return state;
      const outbox = state.outbox.filter(
        (item) => item.clientMessageId !== action.clientMessageId,
      );
      if (outbox.length === state.outbox.length) return state;
      return {
        ...state,
        outbox,
      };
    }

    case 'OLDER_LOAD_START': {
      if (!state.room) return state;
      return {
        ...state,
        older: { status: 'loading', before: action.before },
      };
    }

    case 'OLDER_LOAD_OK': {
      if (!state.room) return state;
      if (state.older.status !== 'loading' || state.older.before !== action.before) {
        return state;
      }
      const incoming = normalizeSnapshotMessages(action.messages).filter(
        (m) => !state.deletedIds.has(m.id),
      );
      const merged = mergeOlder(state.messages, incoming);
      const addedCount = merged.length - state.messages.length;
      const clearMissed =
        !action.hasMore ||
        (merged.length > 0 && state.missedSince !== null && merged[0].createdAt <= state.missedSince);
      return {
        ...state,
        messages: merged,
        hasOlder: action.hasMore,
        reachedStart: !action.hasMore,
        older: { status: 'idle', before: null },
        missedSince: clearMissed ? null : state.missedSince,
        lastOlderAddedCount: addedCount,
      };
    }

    case 'OLDER_LOAD_FAIL': {
      if (!state.room) return state;
      if (state.older.status !== 'loading' || state.older.before !== action.before) {
        return state;
      }
      return {
        ...state,
        older: { status: 'failed', before: action.before },
      };
    }

    case 'RETURN_WALK_START': {
      // No `before`: no page of the button or the scroll is accepted while the walk runs.
      if (!state.room) return state;
      return { ...state, older: { status: 'loading', before: null } };
    }

    case 'RETURN_WALK_DONE': {
      if (!state.room) return state;
      if (state.deletedIds.has(action.snapshotFirstId)) {
        return {
          ...state,
          hasOlder: true,
          reachedStart: false,
          older: { status: 'failed', before: state.messages[0]?.id ?? null },
        };
      }
      const normalizedPages = normalizeSnapshotMessages(action.pages);
      const nextMessages = replaceBefore(state.messages, action.snapshotFirstId, normalizedPages);
      const nextHasOlder = action.failed ? true : action.hasMore;
      const nextReachedStart = !action.failed && !action.hasMore;
      const clearMissed =
        !nextHasOlder ||
        (nextMessages.length > 0 &&
          state.missedSince !== null &&
          nextMessages[0].createdAt <= state.missedSince);
      return {
        ...state,
        messages: nextMessages,
        hasOlder: nextHasOlder,
        reachedStart: nextReachedStart,
        missedSince: clearMissed ? null : state.missedSince,
        older: action.failed
          ? { status: 'failed', before: nextMessages[0]?.id ?? null }
          : { status: 'idle', before: null },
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

export function roomReducer(state: RoomState, action: RoomAction): RoomState {
  const next = clearAuthors(dropDeleted(reduce(state, action)));
  if (next.watchers.length > 0 && !selectIsHost(next)) {
    return { ...next, watchers: [] };
  }
  return next;
}

export function selectMe(state: RoomState): LiveParticipantWithPresence | null {
  if (!state.myUserId) return null;
  return state.participants.find((p) => p.userId === state.myUserId) ?? null;
}

export function selectOthers(state: RoomState): LiveParticipantWithPresence[] {
  // A viewer has no own tile, so they also see the tab in which they take part.
  if (!state.myUserId || state.isLurking) return state.participants;
  return state.participants.filter((p) => p.userId !== state.myUserId);
}

export function selectCanControl(state: RoomState): boolean {
  // A viewer has no controls, not even in their own room.
  return Boolean(!state.isLurking && state.myUserId && state.controllerUserId === state.myUserId);
}

export function selectMyRole(state: RoomState): Role {
  if (!state.myUserId) return 'member';
  return computeMyRole(state.participants, state.room?.hostUserId ?? null, state.myUserId);
}

export function selectIsHost(state: RoomState): boolean {
  return selectMyRole(state) === 'host';
}

export function selectChatLocked(state: RoomState): boolean {
  return !state.isLurking && isChatLocked(state);
}

/** Another tab of mine is the newest one: it alone plays sound and sends mic and camera. */
export function selectIsOlderTab(state: RoomState): boolean {
  const me = selectMe(state);
  return Boolean(
    state.connection === 'live' &&
      !state.isLurking &&
      me?.connected &&
      me.socketId &&
      state.mySocketId &&
      me.socketId !== state.mySocketId,
  );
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
