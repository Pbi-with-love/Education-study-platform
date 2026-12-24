import type {
  AckResult,
  ClientToServerEvents,
  ParticipantStatus,
  RoomSnapshot,
} from '@nexus/contracts';
import type { HttpError } from '../../../lib/http';
import type { TypedSocket } from '../../../lib/socket';
import {
  getMemberRemovedMessage,
  getReconnectRefusalMessage,
  ROOM_MESSAGES,
} from './messages';
import type { RoomAction } from './roomReducer';

export type RoomEndReason =
  | { kind: 'auth_lost'; status: 401 | 403; message: string }
  | {
      kind: 'lobby';
      cause: 'handshake_refused' | 'kicked' | 'banned' | 'closed' | 'join_refused';
      message: string;
    }
  | { kind: 'left' };

export interface JoinParams {
  roomId: string;
  sessionId: string;
  lurk: boolean;
  mediaState: { isMicOn: boolean; isCameraOn: boolean };
  status: ParticipantStatus;
}

export interface RoomConnectionOptions {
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
}

const ACK_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 1_000;

interface PendingCommand {
  timer: ReturnType<typeof setTimeout>;
  settle: (result: AckResult) => void;
  isJoin: boolean;
}

export interface RoomConnection {
  start: () => void;
  stop: () => void;
  send: <E extends keyof ClientToServerEvents>(
    event: E,
    payload: Parameters<ClientToServerEvents[E]>[0],
  ) => Promise<AckResult>;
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
    getJoinParams,
  } = options;

  let socket: TypedSocket | null = null;
  let active = false;
  let live = false;
  let hasBeenLive = false;
  let inFlightAttempt = false;
  let refreshedForOutage = false;
  let serverDisconnectCount = 0;
  let attemptId = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let cleanupListeners: (() => void) | null = null;
  const pendingCommands = new Set<PendingCommand>();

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
      if (notifyDrop && !cmd.isJoin) {
        onToast(ROOM_MESSAGES.ACK_DROPPED);
      }
      cmd.settle({ ok: false, code: 'INTERNAL', message: ROOM_MESSAGES.ACK_DROPPED });
    }
  }

  function teardownSocketAndListeners() {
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
    if (!active || inFlightAttempt) return;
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

    if (!socket || !active || myAttempt !== attemptId) {
      inFlightAttempt = false;
      return;
    }

    const token = getAccessToken();
    socket.auth = { token };
    socket.connect();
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

    const onParticipantJoined = (payload: Parameters<TypedSocket['on']>[0] extends never ? never : { roomId: string; participant: RoomSnapshot['participants'][number] }) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PARTICIPANT_JOINED', payload });
    };

    const onParticipantUpdated = (payload: { roomId: string; participant: RoomSnapshot['participants'][number] }) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PARTICIPANT_UPDATED', payload });
    };

    const onParticipantLeft = (payload: { roomId: string; userId: string }) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PARTICIPANT_LEFT', payload });
    };

    const onPhaseChanged = (payload: { roomId: string; phase: RoomSnapshot['phase'] }) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_PHASE_CHANGED', payload });
    };

    const onController = (payload: { roomId: string; controllerUserId: string | null }) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_CONTROLLER_CHANGED', payload });
    };

    const onPomodoroSync = (payload: NonNullable<RoomSnapshot['timer']>) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_POMODORO_SYNC', payload });
    };

    const onPomodoroEnded = (payload: { roomId: string; cycleType?: NonNullable<RoomSnapshot['timer']>['cycleType'] }) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_POMODORO_ENDED', payload });
    };

    const onChatNew = (payload: Parameters<NonNullable<Parameters<TypedSocket['on']>[1]>>[0]) => {
      if (!active) return;
      onDispatch({
        type: 'EVENT_CHAT_NEW',
        payload: payload as RoomAction & { type: 'EVENT_CHAT_NEW' } extends { payload: infer P } ? P : never,
      });
    };

    const onReactionNew = (payload: RoomAction & { type: 'EVENT_REACTION_NEW' } extends { payload: infer P } ? P : never) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_REACTION_NEW', payload });
    };

    const onReactionRemoved = (payload: RoomAction & { type: 'EVENT_REACTION_REMOVED' } extends { payload: infer P } ? P : never) => {
      if (!active) return;
      onDispatch({ type: 'EVENT_REACTION_REMOVED', payload });
    };

    const onRoomClosed = (payload: { roomId: string; closedByUserId: string; message: string }) => {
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

    const onMemberRemoved = (payload: { roomId: string; userId: string; reason: 'kicked' | 'banned' }) => {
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
    s.on('chat:new', onChatNew as never);
    s.on('reaction:new', onReactionNew);
    s.on('reaction:removed', onReactionRemoved);
    s.on('room:closed', onRoomClosed);
    s.on('member:removed', onMemberRemoved);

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
      s.off('chat:new', onChatNew as never);
      s.off('reaction:new', onReactionNew);
      s.off('reaction:removed', onReactionRemoved);
      s.off('room:closed', onRoomClosed);
      s.off('member:removed', onMemberRemoved);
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
  ): Promise<AckResult> {
    if (!active || !live || !socket) {
      onToast(ROOM_MESSAGES.OFFLINE);
      return Promise.resolve({
        ok: false,
        code: 'INTERNAL',
        message: ROOM_MESSAGES.OFFLINE,
      });
    }

    return new Promise<AckResult>((resolve) => {
      let settled = false;
      const cmd: PendingCommand = {
        isJoin: false,
        timer: setTimeout(() => {
          if (settled) return;
          settled = true;
          pendingCommands.delete(cmd);
          if (!active) {
            resolve({ ok: false, code: 'INTERNAL', message: ROOM_MESSAGES.ACK_TIMEOUT });
            return;
          }
          onToast(ROOM_MESSAGES.ACK_TIMEOUT);
          resolve({ ok: false, code: 'INTERNAL', message: ROOM_MESSAGES.ACK_TIMEOUT });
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

          if (!result.ok) {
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
