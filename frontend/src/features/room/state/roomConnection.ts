import type {
  AckResult,
  ChatMessage,
  ClientToServerEvents,
  ErrorCode,
  ParticipantStatus,
  RoomMessagesResponse,
  RoomSnapshot,
  RoomEntry,
  RoomSeating,
  ServerToClientEvents,
} from '@nexus/contracts';
import type {
  RoomJoinInput,
  StudyPresence,
} from '../types';
import { hasConnectedSeat, matchesSnapshot } from './admission';
import { errorText } from '../../../lib/errors';
import type { HttpError } from '../../../lib/http';
import type { TypedSocket } from '../../../lib/socket';
import {
  ackErrorText,
  getMemberRemovedMessage,
  getReconnectRefusalMessage,
  ROOM_MESSAGES,
} from './messages';
import { repeatSendingOutbox, walkPagesOnReturn, type SendResult } from './chatRecovery';
import type { OutboxMessage, RoomAction, RoomMessage } from './roomReducer';

export type { SendResult };

export function extractChatMessage(data: unknown): ChatMessage | undefined {
  if (
    typeof data === 'object' &&
    data !== null &&
    'id' in data &&
    typeof (data as { id: unknown }).id === 'string'
  ) {
    return data as ChatMessage;
  }
  return undefined;
}

export function mapChatSendFailure(res: Extract<SendResult, { ok: false }>): {
  reason: string;
  code?: ErrorCode;
} {
  if ('local' in res && res.local === 'timeout') {
    return { reason: ROOM_MESSAGES.UNCONFIRMED_MESSAGE, code: res.code };
  }
  return {
    reason: ackErrorText(res, { MESSAGE_NOT_FOUND: ROOM_MESSAGES.MESSAGE_DELETED }),
    code: res.code,
  };
}

export type RoomEndReason =
  | { kind: 'auth_lost'; status: 401 | 403; message: string }
  | {
      kind: 'lobby';
      cause: 'handshake_refused' | 'kicked' | 'banned' | 'closed' | 'join_refused' | 'watch_ended';
      message: string;
      beforeEntry?: boolean;
      code?: ErrorCode;
    }
  | { kind: 'left' };

interface JoinParams {
  roomId: string;
  sessionId?: string;
  lurk: boolean;
  inviteCode?: string;
  status: ParticipantStatus;
  studyPresence?: StudyPresence;
}

type ExtendedClientPayload<E extends keyof ClientToServerEvents> =
  Parameters<ClientToServerEvents[E]>[0] &
  (E extends 'room:join' | 'participant:status'
    ? { studyPresence?: StudyPresence }
    : unknown);

interface RoomConnectionOptions {
  admission?: {
    modern: boolean;
    userId: string;
    requestId?: string;
    entry?: RoomEntry;
    checkOwnedEntry?: () => Promise<boolean>;
  };
  getSocket: () => TypedSocket;
  refreshSession: () => Promise<{ accessToken: string }>;
  getAccessToken: () => string | null;
  now?: () => number;
  windowTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  onDispatch: (action: RoomAction) => void;
  onEnded: (reason: RoomEndReason) => void;
  onToast: (message: string) => void;
  onSnapshotApplied?: (snapshot: RoomSnapshot) => void;
  getJoinParams: () => JoinParams;
  getOutbox?: () => OutboxMessage[];
  getHeldMessages?: () => RoomMessage[];
  getMessagesPage?: (
    roomId: string,
    before: string,
    signal: AbortSignal,
  ) => Promise<RoomMessagesResponse>;
  isQuiet?: () => boolean;
  /** Changes the words when the way back is refused. */
  isLoggedVisit?: boolean;
  /** The join was refused because the account is suspended. */
  onSuspended?: (until: string | null) => void;
}

const ACK_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 1_000;
// shortcut: fixed limit, and no virtual list; add one when long chats get slow
const MAX_RETURN_WALK_PAGES = 5;

interface PendingCommand {
  timer: ReturnType<typeof setTimeout>;
  settle: (result: SendResult) => void;
  isJoin: boolean;
  silent?: boolean;
}

export interface RoomConnection {
  start: () => void;
  stop: () => void;
  resume: () => void;
  send: <E extends keyof ClientToServerEvents>(
    event: E,
    payload: ExtendedClientPayload<E>,
    sendOptions?: { silent?: boolean },
  ) => Promise<SendResult>;
  getActiveSocket: () => TypedSocket | null;
  isLive: () => boolean;
  cancelEntry: (cancel: () => Promise<{ roomId: string; sessionId: string } | null>) => Promise<void>;
  leave: (roomId: string, sessionId: string | null) => Promise<SendResult>;
}

export function createRoomConnection(options: RoomConnectionOptions): RoomConnection {
  const {
    admission,
    getSocket,
    refreshSession,
    getAccessToken,
    now = Date.now,
    windowTarget = typeof window !== 'undefined' ? window : null,
    onDispatch,
    onEnded,
    isLoggedVisit,
    onSuspended,
    onToast,
    onSnapshotApplied,
    getJoinParams,
    getOutbox,
    getHeldMessages,
    getMessagesPage,
    isQuiet,
  } = options;

  let socket: TypedSocket | null = null;
  let active = false;
  let live = false;
  let leaving = false;
  let joinSnapshot: ((result: AckResult<RoomSnapshot>) => void) | null = null;
  let seating: RoomSeating | null = null;
  const bufferedSeating = new Map<string, RoomSeating>();
  let sentInitialJoin = false;
  let hasBeenLive = false;
  let inFlightAttempt = false;
  let refreshedForOutage = false;
  let serverDisconnectCount = 0;
  let attemptId = 0;
  let returnGen = 0;
  let walkAbortController: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let cleanupListeners: (() => void) | null = null;
  const pendingCommands = new Set<PendingCommand>();
  const held: Array<() => void> = [];

  function quiet(): boolean {
    return Boolean(isQuiet?.());
  }

  function cancelReturnWork() {
    returnGen += 1;
    if (walkAbortController) {
      walkAbortController.abort();
      walkAbortController = null;
    }
  }

  function clearRetryTimer() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function clearAllPending(notifyDrop: boolean) {
    for (const cmd of [...pendingCommands]) {
      pendingCommands.delete(cmd);
      clearTimeout(cmd.timer);
      if (notifyDrop && !cmd.isJoin && !cmd.silent) {
        onToast(ROOM_MESSAGES.ACK_DROPPED);
      }
      cmd.settle({
        ok: false,
        code: 'INTERNAL',
        message: ROOM_MESSAGES.ACK_DROPPED,
        local: 'dropped',
      });
    }
  }

  function clearSeating() {
    seating = null;
    bufferedSeating.clear();
  }

  function teardownSocketAndListeners() {
    joinSnapshot = null;
    clearSeating();
    cancelReturnWork();
    clearRetryTimer();
    clearAllPending(false);
    windowTarget?.removeEventListener('online', handleOnline);
    cleanupListeners?.();
    cleanupListeners = null;
    if (socket) {
      socket.disconnect();
      socket = null;
    }
  }

  function endStay(reason: RoomEndReason) {
    if (!active) return;
    if (quiet()) {
      held.push(() => endStay(reason));
      return;
    }
    active = false;
    live = false;
    inFlightAttempt = false;
    attemptId += 1;
    teardownSocketAndListeners();
    onEnded(reason);
  }

  function scheduleNextAttempt() {
    if (!active || leaving) return;
    clearRetryTimer();
    // shortcut: fixed delay, add backoff when many users reconnect at once
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void runAttempt();
    }, RETRY_DELAY_MS);
  }

  async function runAttempt() {
    if (!active || leaving || live || inFlightAttempt) return;
    if (quiet()) {
      held.push(() => void runAttempt());
      return;
    }
    clearRetryTimer();
    inFlightAttempt = true;
    const myAttempt = ++attemptId;

    if (!refreshedForOutage) {
      try {
        await refreshSession();
      } catch (rawError) {
        if (!active || myAttempt !== attemptId) return;
        inFlightAttempt = false;
        const err = rawError as HttpError;
        // The session has ended already, and the address stays as it is.
        if (err.code === 'SUSPENDED') return;
        if (err.status === 401) {
          endStay({
            kind: 'auth_lost',
            status: 401,
            message: ROOM_MESSAGES.REFRESH_401,
          });
          return;
        }
        if (err.status === 403) {
          endStay({
            kind: 'auth_lost',
            status: 403,
            message: err.message || ROOM_MESSAGES.REFRESH_401,
          });
          return;
        }
        scheduleNextAttempt();
        return;
      }

      if (!active || myAttempt !== attemptId) return;
      refreshedForOutage = true;
    }

    if (!socket || !active || live || myAttempt !== attemptId) {
      inFlightAttempt = false;
      return;
    }

    if (!hasBeenLive && sentInitialJoin && admission?.checkOwnedEntry) {
      const current = await admission.checkOwnedEntry();
      if (!active || leaving || myAttempt !== attemptId) return;
      if (!current) {
        endStay({ kind: 'lobby', cause: 'join_refused', beforeEntry: true,
          message: 'Entry could not be confirmed. Try again.' });
        return;
      }
    }

    const token = getAccessToken();
    socket.auth = { token };
    if (socket.connected) {
      emitJoinOnConnect();
    } else {
      socket.connect();
    }
  }

  function handleOnline() {
    if (!active || leaving || live || inFlightAttempt) return;
    clearRetryTimer();
    void runAttempt();
  }

  function emitJoinOnConnect() {
    if (!active || leaving || !socket) return;
    const myAttempt = ++attemptId;
    const params = getJoinParams();
    const requestId = hasBeenLive ? undefined : admission?.requestId;
    sentInitialJoin = true;
    clearSeating();

    onDispatch({ type: 'JOIN_ATTEMPT_START' });

    let settled = false;
    const cmd: PendingCommand = {
      isJoin: true,
      timer: setTimeout(() => {
        if (settled) return;
        settled = true;
        pendingCommands.delete(cmd);
        if (!active || myAttempt !== attemptId) return;
        inFlightAttempt = false;
        joinSnapshot = null;
        if (!admission?.modern && socket?.connected) socket.disconnect();
        scheduleNextAttempt();
      }, ACK_TIMEOUT_MS),
      settle: () => {
        settled = true;
      },
    };
    pendingCommands.add(cmd);

    const joinPayload: RoomJoinInput = {
      roomId: params.roomId,
      sessionId: params.sessionId,
      ...(requestId ? { requestId } : {}),
      lurk: params.lurk,
      ...(params.inviteCode ? { inviteCode: params.inviteCode } : {}),
      status: params.status,
      ...(params.studyPresence ? { studyPresence: params.studyPresence } : {}),
    };
    const receive = (result: AckResult<RoomSnapshot>) => {
      if (settled || !active || leaving || myAttempt !== attemptId || !socket?.connected) return;
      if (result.ok && result.data && admission && (admission.modern || result.data.seating !== undefined)
        && !matchesSnapshot(result.data, {
          ...params, requestId, userId: admission.userId, modern: admission.modern,
          entry: hasBeenLive ? undefined : admission.entry,
        })) return;
      settled = true;
      pendingCommands.delete(cmd);
      clearTimeout(cmd.timer);

      joinSnapshot = null;
      inFlightAttempt = false;

      if (result.ok && result.data) {
        const wasReconnect = hasBeenLive;
        const heldMessages = wasReconnect && getHeldMessages ? getHeldMessages() : [];
        cancelReturnWork();
        const myGen = returnGen;

        live = true;
        hasBeenLive = true;
        refreshedForOutage = false;
        serverDisconnectCount = 0;

        const snapshot = result.data;
        seating = params.lurk ? null : snapshot.seating ?? null;
        const replacement = seating ? bufferedSeating.get(seating.sessionId) : undefined;
        bufferedSeating.clear();
        if (seating && replacement && replacement.seatRevision > seating.seatRevision) {
          if (!admission || !hasConnectedSeat(replacement, params.roomId, snapshot.sessionId, admission.userId)) {
            live = false;
            hasBeenLive = wasReconnect;
            clearSeating();
            scheduleNextAttempt();
            return;
          }
          seating = replacement;
        }
        const accepted = snapshot.seating === undefined ? snapshot : { ...snapshot, seating };
        onDispatch({
          type: 'SNAPSHOT_APPLIED',
          snapshot: accepted,
          receivedAt: now(),
          socketId: socket?.id,
        });
        onSnapshotApplied?.(accepted);

        const latest = getJoinParams();

        if (wasReconnect) {
          const sendingOutbox = (getOutbox?.() ?? []).filter(
            (entry) => entry.state === 'sending',
          );
          if (sendingOutbox.length > 0) {
            const sessionId = result.data.sessionId ?? latest.sessionId ?? '';
            void repeatSendingOutbox({
              entries: sendingOutbox,
              roomId: latest.roomId,
              sessionId,
              getOutbox,
              isCurrent: () => active && live && myGen === returnGen,
              sendChat: (payload) => send('chat:send', payload, { silent: true }),
              extractChatMessage,
              mapChatSendFailure,
              onDispatch,
            });
          }

          if (getMessagesPage && result.data.messages.length >= 50 && heldMessages.length > 0) {
            const snapshotFirst = result.data.messages[0];
            const oldestHeld = heldMessages[0];
            const snapshotIds = new Set(result.data.messages.map((m) => m.id));
            if (
              !snapshotIds.has(oldestHeld.id) &&
              oldestHeld.createdAt <= snapshotFirst.createdAt
            ) {
              void walkPagesOnReturn({
                roomId: latest.roomId,
                snapshotFirstId: snapshotFirst.id,
                oldestHeld,
                isCurrent: () => active && myGen === returnGen,
                getMessagesPage,
                onDispatch,
                onController: (controller) => {
                  walkAbortController = controller;
                },
                timeoutMs: ACK_TIMEOUT_MS,
                maxPages: MAX_RETURN_WALK_PAGES,
              });
            }
          }
        }
        return;
      }

      const failure = result.ok ? {} : result;
      const code = !result.ok ? result.code : undefined;

      if (!result.ok && result.code === 'SUSPENDED') {
        stop();
        onSuspended?.(result.until ?? null);
        return;
      }

      if (!hasBeenLive) {
        endStay({
          kind: 'lobby',
          cause: 'join_refused',
          message: errorText(failure),
          beforeEntry: true,
          ...(admission?.modern ? { code } : {}),
        });
        return;
      }

      if (code === 'INTERNAL' || code === 'RATE_LIMITED') {
        scheduleNextAttempt();
        return;
      }

      endStay({
        kind: 'lobby',
        cause: 'join_refused',
        message: getReconnectRefusalMessage(failure, isLoggedVisit),
      });
    };
    if (requestId) joinSnapshot = receive;
    socket.emit('room:join', joinPayload, receive);
  }

  function bindSocketListeners(s: TypedSocket) {
    const onSnapshot: ServerToClientEvents['room:snapshot'] = (snapshot) => {
      if (snapshot.entryRequestId) joinSnapshot?.({ ok: true, data: snapshot });
    };

    const onSeating: ServerToClientEvents['room:seating'] = (replacement) => {
      if (!active || leaving || !s.connected || !admission) return;
      const params = getJoinParams();
      if (params.lurk || replacement.roomId !== params.roomId) return;
      if (!live) {
        const previous = bufferedSeating.get(replacement.sessionId);
        if (!previous || replacement.seatRevision > previous.seatRevision) {
          bufferedSeating.set(replacement.sessionId, replacement);
        }
        return;
      }
      if (!seating || replacement.sessionId !== seating.sessionId || replacement.seatRevision <= seating.seatRevision) return;
      if (!hasConnectedSeat(replacement, params.roomId, seating.sessionId, admission.userId)) {
        live = false;
        clearSeating();
        onDispatch({ type: 'CONNECTION_DROPPED' });
        void runAttempt();
        return;
      }
      seating = replacement;
      onDispatch({ type: 'SEATING_REPLACED', seating });
    };

    const onConnect = () => {
      if (!active) return;
      emitJoinOnConnect();
    };

    const onDisconnect = (reason: string) => {
      if (!active) return;
      if (quiet()) {
        held.push(() => onDisconnect(reason));
        return;
      }
      live = false;
      inFlightAttempt = false;
      cancelReturnWork();
      clearAllPending(true);
      joinSnapshot = null;
      clearSeating();
      onDispatch({ type: 'CONNECTION_DROPPED' });
      if (leaving) return;

      if (reason === 'io server disconnect') {
        serverDisconnectCount += 1;
        if (serverDisconnectCount >= 2) {
          endStay({
            kind: 'lobby',
            cause: 'handshake_refused',
            message: ROOM_MESSAGES.HANDSHAKE_REFUSED,
          });
          return;
        }
        refreshedForOutage = false;
        void runAttempt();
        return;
      }

      void runAttempt();
    };

    const onConnectError = () => {
      if (!active) return;
      if (quiet()) {
        held.push(() => onConnectError());
        return;
      }
      inFlightAttempt = false;

      if (s.active === false) {
        if (refreshedForOutage) {
          endStay({
            kind: 'lobby',
            cause: 'handshake_refused',
            message: ROOM_MESSAGES.HANDSHAKE_REFUSED,
          });
          return;
        }
        // First connection failed handshake before any refresh -> try once with a fresh token
        refreshedForOutage = false;
        onDispatch({ type: 'CONNECTION_DROPPED' });
        void runAttempt();
        return;
      }

      if (hasBeenLive) {
        onDispatch({ type: 'CONNECTION_DROPPED' });
      }
      scheduleNextAttempt();
    };

    const onParticipantJoined: ServerToClientEvents['participant:joined'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PARTICIPANT_JOINED', payload });
    };

    const onParticipantUpdated: ServerToClientEvents['participant:updated'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PARTICIPANT_UPDATED', payload });
    };

    const onParticipantLeft: ServerToClientEvents['participant:left'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PARTICIPANT_LEFT', payload });
    };

    const onPhaseChanged: ServerToClientEvents['room:phase:changed'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PHASE_CHANGED', payload });
    };

    const onController: ServerToClientEvents['room:controller'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_CONTROLLER_CHANGED', payload });
    };

    const onPomodoroSync: ServerToClientEvents['pomodoro:sync'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_POMODORO_SYNC', payload });
    };

    const onPomodoroEnded: ServerToClientEvents['pomodoro:ended'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_POMODORO_ENDED', payload });
    };

    const onChatNew: ServerToClientEvents['chat:new'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_CHAT_NEW', payload });
    };

    const onReactionNew: ServerToClientEvents['reaction:new'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_REACTION_NEW', payload });
    };

    const onReactionRemoved: ServerToClientEvents['reaction:removed'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_REACTION_REMOVED', payload });
    };

    const onRoomClosed: ServerToClientEvents['room:closed'] = (payload) => {
      if (!active) return;
      if (quiet()) {
        held.push(() => onRoomClosed(payload));
        return;
      }
      const params = getJoinParams();
      if (payload.roomId !== params.roomId) return;
      onDispatch({ type: 'EVENT_ROOM_CLOSED', payload });
      endStay({
        kind: 'lobby',
        cause: 'closed',
        message: payload.message || 'The room has been closed by the host.',
      });
    };

    const onMemberRemoved: ServerToClientEvents['member:removed'] = (payload) => {
      if (!active) return;
      if (quiet()) {
        held.push(() => onMemberRemoved(payload));
        return;
      }
      const params = getJoinParams();
      if (payload.roomId !== params.roomId) return;
      onDispatch({ type: 'EVENT_MEMBER_REMOVED', payload });
      endStay({
        kind: 'lobby',
        cause: payload.reason === 'banned' ? 'banned' : 'kicked',
        message: getMemberRemovedMessage(payload.reason),
      });
    };

    const onGoalUpdated: ServerToClientEvents['goal:updated'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_GOAL_UPDATED', payload });
    };

    const onQuestionUpdated: ServerToClientEvents['question:updated'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_QUESTION_UPDATED', payload });
    };

    const onQuestionMine: ServerToClientEvents['question:mine'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_QUESTION_MINE', payload });
    };

    const onSessionEnded: ServerToClientEvents['session:ended'] = (payload) => {
      if (!active) return;
      if (seating?.roomId === payload.roomId && seating.sessionId === payload.sessionId) clearSeating();
      onDispatch({ type: 'EVENT_SESSION_ENDED', payload });
    };

    const onViewers: ServerToClientEvents['room:viewers'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_VIEWERS', payload });
    };

    const onMessageDeleted: ServerToClientEvents['message:deleted'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_MESSAGE_DELETED', payload });
    };

    const onQuestionDeleted: ServerToClientEvents['question:deleted'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_QUESTION_DELETED', payload });
    };

    const onAuthorsCleared: ServerToClientEvents['room:authors-cleared'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_AUTHORS_CLEARED', payload });
    };

    const onPreview: ServerToClientEvents['room:preview'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PREVIEW', payload });
    };

    const onWatchers: ServerToClientEvents['room:watchers'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_WATCHERS', payload });
    };

    const onMediaCallCount: ServerToClientEvents['media:call-count'] = (payload) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_MEDIA_CALL_COUNT', payload });
    };

    const onWatchEnded: ServerToClientEvents['room:watch-ended'] = (payload) => {
      if (!active) return;
      if (quiet()) {
        held.push(() => onWatchEnded(payload));
        return;
      }
      const params = getJoinParams();
      if (payload.roomId !== params.roomId) return;
      endStay({
        kind: 'lobby',
        cause: 'watch_ended',
        message: 'Preview is locked by the host.',
      });
    };

    s.on('room:snapshot', onSnapshot);
    s.on('room:seating', onSeating);
    s.on('room:viewers', onViewers);
    s.on('message:deleted', onMessageDeleted);
    s.on('question:deleted', onQuestionDeleted);
    s.on('room:authors-cleared', onAuthorsCleared);
    s.on('room:preview', onPreview);
    s.on('room:watchers', onWatchers);
    s.on('media:call-count', onMediaCallCount);
    s.on('room:watch-ended', onWatchEnded);
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('connect_error', onConnectError);
    s.on('participant:joined', onParticipantJoined);
    s.on('participant:updated', onParticipantUpdated);
    s.on('participant:left', onParticipantLeft);
    s.on('room:phase:changed', onPhaseChanged);
    s.on('room:controller', onController);
    s.on('pomodoro:sync', onPomodoroSync);
    s.on('pomodoro:ended', onPomodoroEnded);
    s.on('chat:new', onChatNew);
    s.on('reaction:new', onReactionNew);
    s.on('reaction:removed', onReactionRemoved);
    s.on('room:closed', onRoomClosed);
    s.on('member:removed', onMemberRemoved);
    s.on('goal:updated', onGoalUpdated);
    s.on('question:updated', onQuestionUpdated);
    s.on('question:mine', onQuestionMine);
    s.on('session:ended', onSessionEnded);

    cleanupListeners = () => {
      s.off('room:snapshot', onSnapshot);
      s.off('room:seating', onSeating);
      s.off('room:viewers', onViewers);
      s.off('message:deleted', onMessageDeleted);
      s.off('question:deleted', onQuestionDeleted);
      s.off('room:authors-cleared', onAuthorsCleared);
      s.off('room:preview', onPreview);
      s.off('room:watchers', onWatchers);
      s.off('media:call-count', onMediaCallCount);
      s.off('room:watch-ended', onWatchEnded);
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('connect_error', onConnectError);
      s.off('participant:joined', onParticipantJoined);
      s.off('participant:updated', onParticipantUpdated);
      s.off('participant:left', onParticipantLeft);
      s.off('room:phase:changed', onPhaseChanged);
      s.off('room:controller', onController);
      s.off('pomodoro:sync', onPomodoroSync);
      s.off('pomodoro:ended', onPomodoroEnded);
      s.off('chat:new', onChatNew);
      s.off('reaction:new', onReactionNew);
      s.off('reaction:removed', onReactionRemoved);
      s.off('room:closed', onRoomClosed);
      s.off('member:removed', onMemberRemoved);
      s.off('goal:updated', onGoalUpdated);
      s.off('question:updated', onQuestionUpdated);
      s.off('question:mine', onQuestionMine);
      s.off('session:ended', onSessionEnded);
    };
  }

  function start() {
    if (active) {
      stop();
    }
    held.length = 0;
    active = true;
    live = false;
    hasBeenLive = false;
    leaving = false;
    sentInitialJoin = false;
    inFlightAttempt = false;
    refreshedForOutage = false;
    serverDisconnectCount = 0;
    attemptId += 1;

    socket = getSocket();
    bindSocketListeners(socket);
    windowTarget?.addEventListener('online', handleOnline);

    const token = getAccessToken();
    socket.auth = { token };
    if (socket.connected) {
      emitJoinOnConnect();
    } else {
      socket.connect();
    }
  }

  function stop() {
    held.length = 0;
    if (!active && !socket) return;
    active = false;
    live = false;
    inFlightAttempt = false;
    attemptId += 1;
    teardownSocketAndListeners();
  }

  function resume() {
    if (!active || quiet()) return;
    const pending = held.splice(0, held.length);
    for (const fn of pending) {
      fn();
    }
  }

  function send<E extends keyof ClientToServerEvents>(
    event: E,
    payload: ExtendedClientPayload<E>,
    sendOptions?: { silent?: boolean },
  ): Promise<SendResult> {
    if (!active || !live || !socket) {
      onToast(ROOM_MESSAGES.OFFLINE);
      return Promise.resolve({
        ok: false,
        code: 'INTERNAL',
        message: ROOM_MESSAGES.OFFLINE,
        local: 'offline',
      });
    }

    const currentSocket = socket;
    const silent = Boolean(sendOptions?.silent);

    return new Promise<SendResult>((resolve) => {
      let settled = false;
      const cmd: PendingCommand = {
        isJoin: false,
        silent,
        timer: setTimeout(() => {
          if (settled) return;
          settled = true;
          pendingCommands.delete(cmd);
          if (!active) {
            resolve({
              ok: false,
              code: 'INTERNAL',
              message: ROOM_MESSAGES.ACK_TIMEOUT,
              local: 'timeout',
            });
            return;
          }
          if (!silent) {
            onToast(ROOM_MESSAGES.ACK_TIMEOUT);
          }
          resolve({
            ok: false,
            code: 'INTERNAL',
            message: ROOM_MESSAGES.ACK_TIMEOUT,
            local: 'timeout',
          });
        }, ACK_TIMEOUT_MS),
        settle: (res) => {
          if (settled) return;
          settled = true;
          resolve(res);
        },
      };
      pendingCommands.add(cmd);

      const ack = (result: AckResult) => {
        if (settled) return;
        settled = true;
        pendingCommands.delete(cmd);
        clearTimeout(cmd.timer);

        if (!active) {
          resolve(result);
          return;
        }

        if (!result.ok && !silent) {
          onToast(ackErrorText(result));
        }
        resolve(result);
      };

      const emit = currentSocket.emit as <K extends keyof ClientToServerEvents>(
        ev: K,
        p: Parameters<ClientToServerEvents[K]>[0],
        cb: (res: AckResult) => void,
      ) => TypedSocket;
      emit.call(currentSocket, event, payload, ack);
    });
  }

  async function leave(roomId: string, sessionId: string | null, confirmedByCancel = false): Promise<SendResult> {
    leaving = true;
    clearRetryTimer();
    clearSeating();
    if (confirmedByCancel && socket?.connected) live = true;
    const result = live && socket?.connected
      ? send('room:leave', { roomId, sessionId }, { silent: true })
      : Promise.resolve({ ok: false as const, code: 'INTERNAL' as const, message: ROOM_MESSAGES.OFFLINE, local: 'offline' as const });
    live = false;
    onDispatch({ type: 'CONNECTION_DROPPED' });
    try {
      return await result;
    } finally {
      stop();
    }
  }

  async function cancelEntry(cancel: () => Promise<{ roomId: string; sessionId: string } | null>): Promise<void> {
    leaving = true;
    clearRetryTimer();
    try {
      const confirmed = await cancel();
      if (confirmed && socket?.connected) await leave(confirmed.roomId, confirmed.sessionId, true);
    } finally {
      stop();
    }
  }

  return {
    cancelEntry,
    leave,
    start,
    stop,
    resume,
    send,
    getActiveSocket: () => socket,
    isLive: () => live,
  };
}
