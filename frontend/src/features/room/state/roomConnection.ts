import type {
  AckResult,
  ChatMessage,
  ClientToServerEvents,
  ErrorCode,
  ParticipantStatus,
  RoomMessagesResponse,
  RoomSnapshot,
  ServerToClientEvents,
  UnlockedAchievement,
} from '@nexus/contracts';
import type { HttpError } from '../../../lib/http';
import type { TypedSocket } from '../../../lib/socket';
import { mergeOlder, reaches } from './history';
import {
  getMemberRemovedMessage,
  getReconnectRefusalMessage,
  ROOM_MESSAGES,
} from './messages';
import type { OutboxMessage, RoomAction, RoomMessage } from './roomReducer';

export type SendResult =
  | AckResult
  | {
      ok: false;
      code: ErrorCode;
      message: string;
      local: 'offline' | 'dropped' | 'timeout';
    };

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
  if (res.code === 'MESSAGE_NOT_FOUND') {
    return { reason: ROOM_MESSAGES.MESSAGE_DELETED, code: res.code };
  }
  return { reason: res.message || 'Could not send message.', code: res.code };
}

export type RoomEndReason =
  | { kind: 'auth_lost'; status: 401 | 403; message: string }
  | {
      kind: 'lobby';
      cause: 'handshake_refused' | 'kicked' | 'banned' | 'closed' | 'join_refused';
      message: string;
    }
  | { kind: 'left' };

interface JoinParams {
  roomId: string;
  sessionId?: string;
  lurk: boolean;
  mediaState: { isMicOn: boolean; isCameraOn: boolean };
  status: ParticipantStatus;
}

interface RoomConnectionOptions {
  getSocket: () => TypedSocket;
  refreshSession: () => Promise<{ accessToken: string }>;
  getAccessToken: () => string | null;
  now?: () => number;
  windowTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  onDispatch: (action: RoomAction) => void;
  onEnded: (reason: RoomEndReason) => void;
  onToast: (message: string) => void;
  onSnapshotApplied?: (snapshot: RoomSnapshot) => void;
  onAchievementUnlocked?: (payload: UnlockedAchievement) => void;
  getJoinParams: () => JoinParams;
  getOutbox?: () => OutboxMessage[];
  getHeldMessages?: () => RoomMessage[];
  getMessagesPage?: (
    roomId: string,
    before: string,
    signal: AbortSignal,
  ) => Promise<RoomMessagesResponse>;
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
  send: <E extends keyof ClientToServerEvents>(
    event: E,
    payload: Parameters<ClientToServerEvents[E]>[0],
    sendOptions?: { silent?: boolean },
  ) => Promise<SendResult>;
  getActiveSocket: () => TypedSocket | null;
  isLive: () => boolean;
}

export function createRoomConnection(options: RoomConnectionOptions): RoomConnection {
  const {
    getSocket,
    refreshSession,
    getAccessToken,
    now = Date.now,
    windowTarget = typeof window !== 'undefined' ? window : null,
    onDispatch,
    onEnded,
    onToast,
    onSnapshotApplied,
    onAchievementUnlocked,
    getJoinParams,
    getOutbox,
    getHeldMessages,
    getMessagesPage,
  } = options;

  let socket: TypedSocket | null = null;
  let active = false;
  let live = false;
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

  function teardownSocketAndListeners() {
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
    active = false;
    live = false;
    inFlightAttempt = false;
    attemptId += 1;
    teardownSocketAndListeners();
    onEnded(reason);
  }

  function scheduleNextAttempt() {
    if (!active) return;
    clearRetryTimer();
    // shortcut: fixed delay, add backoff when many users reconnect at once
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void runAttempt();
    }, RETRY_DELAY_MS);
  }

  async function runAttempt() {
    if (!active || live || inFlightAttempt) return;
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

    const token = getAccessToken();
    socket.auth = { token };
    if (socket.connected) {
      emitJoinOnConnect();
    } else {
      socket.connect();
    }
  }

  async function repeatSendingOutbox(
    entries: OutboxMessage[],
    roomId: string,
    sessionId: string,
    myGen: number,
  ) {
    for (const entry of entries) {
      if (!active || !live || myGen !== returnGen) return;
      const latest = getOutbox?.().find((o) => o.clientMessageId === entry.clientMessageId);
      if (getOutbox && (!latest || latest.state !== 'sending')) {
        continue;
      }
      const payload = entry.questionId
        ? {
            roomId,
            sessionId,
            body: entry.body,
            questionId: entry.questionId,
            clientMessageId: entry.clientMessageId,
          }
        : {
            roomId,
            sessionId,
            body: entry.body,
            clientMessageId: entry.clientMessageId,
          };
      const res = await send('chat:send', payload, { silent: true });
      if (!active || myGen !== returnGen) return;
      if (!res.ok) {
        if ('local' in res && res.local === 'dropped') {
          return;
        }
        const failure = mapChatSendFailure(res);
        onDispatch({
          type: 'OUTBOX_ACK_FAIL',
          clientMessageId: entry.clientMessageId,
          reason: failure.reason,
          code: failure.code,
        });
        continue;
      }
      onDispatch({
        type: 'OUTBOX_ACK_OK',
        clientMessageId: entry.clientMessageId,
        message: extractChatMessage(res.data),
      });
    }
  }

  async function walkPagesOnReturn(
    roomId: string,
    snapshotFirstId: string,
    oldestHeld: RoomMessage,
    myGen: number,
  ) {
    if (!getMessagesPage) return;
    let before = snapshotFirstId;
    let walked: RoomSnapshot['messages'] = [];
    let hasMore = true;
    let failed = false;
    onDispatch({ type: 'RETURN_WALK_START' });

    for (let pageIndex = 0; pageIndex < MAX_RETURN_WALK_PAGES; pageIndex += 1) {
      if (!active || myGen !== returnGen) return;
      const controller = new AbortController();
      walkAbortController = controller;
      const timer = setTimeout(() => controller.abort(), ACK_TIMEOUT_MS);

      try {
        const res = await getMessagesPage(roomId, before, controller.signal);
        clearTimeout(timer);
        if (walkAbortController === controller) {
          walkAbortController = null;
        }
        if (!active || myGen !== returnGen) return;

        walked = mergeOlder(walked, res.messages);
        if (!res.hasMore || res.messages.length === 0) {
          hasMore = false;
          break;
        }
        if (reaches(res.messages, oldestHeld)) {
          hasMore = res.hasMore;
          break;
        }
        const nextBefore = res.messages[0].id;
        if (nextBefore === before) {
          hasMore = false;
          break;
        }
        before = nextBefore;
        hasMore = res.hasMore;
      } catch {
        clearTimeout(timer);
        if (walkAbortController === controller) {
          walkAbortController = null;
        }
        if (!active || myGen !== returnGen) return;
        failed = true;
        hasMore = true;
        break;
      }
    }

    if (!active || myGen !== returnGen) return;
    onDispatch({
      type: 'RETURN_WALK_DONE',
      snapshotFirstId,
      pages: walked,
      hasMore,
      failed,
    });
  }

  function handleOnline() {
    if (!active || live || inFlightAttempt) return;
    clearRetryTimer();
    void runAttempt();
  }

  function emitJoinOnConnect() {
    if (!active || !socket) return;
    const myAttempt = attemptId;
    const params = getJoinParams();
    const sentMedia = { ...params.mediaState };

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
        if (socket?.connected) {
          socket.disconnect();
        }
        scheduleNextAttempt();
      }, ACK_TIMEOUT_MS),
      settle: () => {
        settled = true;
      },
    };
    pendingCommands.add(cmd);

    // shortcut: socket.ts marks isScreenSharing optional in schema; mediaState omits it here
    socket.emit(
      'room:join',
      {
        roomId: params.roomId,
        sessionId: params.sessionId,
        lurk: params.lurk,
        mediaState: sentMedia,
        status: params.status,
      },
      (result: AckResult<RoomSnapshot>) => {
        if (settled) return;
        settled = true;
        pendingCommands.delete(cmd);
        clearTimeout(cmd.timer);

        if (!active || myAttempt !== attemptId) return;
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

          onDispatch({
            type: 'SNAPSHOT_APPLIED',
            snapshot: result.data,
            receivedAt: now(),
          });
          onSnapshotApplied?.(result.data);

          // If local media changed between sending room:join and receiving snapshot, sync it now
          const latest = getJoinParams();
          if (
            !latest.lurk &&
            (latest.mediaState.isMicOn !== sentMedia.isMicOn ||
              latest.mediaState.isCameraOn !== sentMedia.isCameraOn)
          ) {
            void send('participant:media', {
              roomId: latest.roomId,
              isMicOn: latest.mediaState.isMicOn,
              isCameraOn: latest.mediaState.isCameraOn,
            });
          }

          if (wasReconnect) {
            const sendingOutbox = (getOutbox?.() ?? []).filter(
              (entry) => entry.state === 'sending',
            );
            if (sendingOutbox.length > 0) {
              const sessionId = result.data.sessionId ?? latest.sessionId ?? '';
              void repeatSendingOutbox(sendingOutbox, latest.roomId, sessionId, myGen);
            }

            if (getMessagesPage && result.data.messages.length >= 50 && heldMessages.length > 0) {
              const snapshotFirst = result.data.messages[0];
              const oldestHeld = heldMessages[0];
              const snapshotIds = new Set(result.data.messages.map((m) => m.id));
              if (
                !snapshotIds.has(oldestHeld.id) &&
                oldestHeld.createdAt <= snapshotFirst.createdAt
              ) {
                void walkPagesOnReturn(latest.roomId, snapshotFirst.id, oldestHeld, myGen);
              }
            }
          }
          return;
        }

        const code = !result.ok ? result.code : undefined;
        const message = !result.ok ? result.message : undefined;

        if (!hasBeenLive) {
          endStay({
            kind: 'lobby',
            cause: 'join_refused',
            message: message || getReconnectRefusalMessage(code, message),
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
          message: getReconnectRefusalMessage(code, message),
        });
      },
    );
  }

  function bindSocketListeners(s: TypedSocket) {
    const onConnect = () => {
      if (!active) return;
      emitJoinOnConnect();
    };

    const onDisconnect = (reason: string) => {
      if (!active) return;
      live = false;
      inFlightAttempt = false;
      cancelReturnWork();
      clearAllPending(true);
      onDispatch({ type: 'CONNECTION_DROPPED' });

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
      const params = getJoinParams();
      if (payload.roomId !== params.roomId) return;
      onDispatch({ type: 'EVENT_MEMBER_REMOVED', payload });
      endStay({
        kind: 'lobby',
        cause: payload.reason === 'banned' ? 'banned' : 'kicked',
        message: getMemberRemovedMessage(payload.reason),
      });
    };

    const onAchievementUnlockedEvent: ServerToClientEvents['achievement:unlocked'] = (payload) => {
      if (!active) return;
      onAchievementUnlocked?.(payload);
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
      onDispatch({ type: 'EVENT_SESSION_ENDED', payload });
    };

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
    s.on('achievement:unlocked', onAchievementUnlockedEvent);
    s.on('goal:updated', onGoalUpdated);
    s.on('question:updated', onQuestionUpdated);
    s.on('question:mine', onQuestionMine);
    s.on('session:ended', onSessionEnded);

    cleanupListeners = () => {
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
      s.off('achievement:unlocked', onAchievementUnlockedEvent);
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
    active = true;
    live = false;
    hasBeenLive = false;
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
    if (!active && !socket) return;
    active = false;
    live = false;
    inFlightAttempt = false;
    attemptId += 1;
    teardownSocketAndListeners();
  }

  function send<E extends keyof ClientToServerEvents>(
    event: E,
    payload: Parameters<ClientToServerEvents[E]>[0],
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

      (socket as unknown as { emit: (ev: string, p: unknown, ack: (r: AckResult) => void) => void }).emit(
        event,
        payload,
        (result: AckResult) => {
          if (settled) return;
          settled = true;
          pendingCommands.delete(cmd);
          clearTimeout(cmd.timer);

          if (!active) {
            resolve(result);
            return;
          }

          if (!result.ok && !silent) {
            onToast(result.message || 'Action failed.');
          }
          resolve(result);
        },
      );
    });
  }

  return {
    start,
    stop,
    send,
    getActiveSocket: () => socket,
    isLive: () => live,
  };
}
