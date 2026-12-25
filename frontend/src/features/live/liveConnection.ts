import type { ServerToClientEvents } from '@nexus/contracts';
import { getAccessToken as defaultGetAccessToken, refreshSession as defaultRefreshSession } from '../../lib/http';
import { createSocket as defaultCreateSocket, type TypedSocket } from '../../lib/socket';

function getHttpStatus(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const { status } = error as { status?: unknown };
    if (typeof status === 'number') return status;
  }
  return undefined;
}

export type LiveEventName = keyof ServerToClientEvents & string;

export interface LiveConnectionOptions {
  createSocket?: () => TypedSocket;
  refreshSession?: () => Promise<{ accessToken: string }>;
  getAccessToken?: () => string | null;
  now?: () => number;
  windowTarget?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
}

export interface LiveConnection {
  start: () => void;
  stop: () => void;
  on: <E extends LiveEventName>(event: E, handler: ServerToClientEvents[E]) => () => void;
  onReconnect: (handler: () => void) => () => void;
}

const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000] as const;
const STABLE_CONNECTION_MS = 10_000;

interface ListenerBinding {
  bind: (s: TypedSocket) => void;
  unbind: (s: TypedSocket) => void;
}

// shortcut: two sockets per tab during a stay, share one when the number of connections matters
export function createLiveConnection(options: LiveConnectionOptions = {}): LiveConnection {
  const {
    createSocket = defaultCreateSocket,
    refreshSession = defaultRefreshSession,
    getAccessToken = defaultGetAccessToken,
    now = Date.now,
    windowTarget = typeof window !== 'undefined' ? window : null,
  } = options;

  let socket: TypedSocket | null = null;
  let active = false;
  let connected = false;
  let connectedAt: number | null = null;
  let hasConnectedOnce = false;
  let inFlightAttempt = false;
  let attemptId = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let backoffIndex = 0;
  let needsRefresh = false;
  let handshakeRefreshed = false;
  let cleanupCoreListeners: (() => void) | null = null;

  const eventBindings = new Set<ListenerBinding>();
  const reconnectListeners = new Set<() => void>();

  function clearRetryTimer() {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  }

  function teardownSocket() {
    clearRetryTimer();
    windowTarget?.removeEventListener('online', handleOnline);
    cleanupCoreListeners?.();
    cleanupCoreListeners = null;
    if (socket) {
      const s = socket;
      for (const binding of eventBindings) {
        binding.unbind(s);
      }
      socket = null;
      s.disconnect();
    }
  }

  function scheduleNextAttempt() {
    if (!active) return;
    clearRetryTimer();
    const delay = BACKOFF_MS[Math.min(backoffIndex, BACKOFF_MS.length - 1)];
    if (backoffIndex < BACKOFF_MS.length - 1) {
      backoffIndex += 1;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void runAttempt();
    }, delay);
  }

  async function runAttempt() {
    if (!active || connected || inFlightAttempt) return;
    clearRetryTimer();
    inFlightAttempt = true;
    const myAttempt = ++attemptId;

    if (needsRefresh) {
      try {
        await refreshSession();
      } catch (rawError) {
        if (!active || myAttempt !== attemptId) return;
        inFlightAttempt = false;
        const status = getHttpStatus(rawError);
        if (status === 401 || status === 403) {
          stop();
          return;
        }
        scheduleNextAttempt();
        return;
      }

      if (!active || myAttempt !== attemptId) return;
      needsRefresh = false;
      handshakeRefreshed = true;
    }

    if (!socket || !active || connected || myAttempt !== attemptId) {
      inFlightAttempt = false;
      return;
    }

    socket.auth = { token: getAccessToken() };
    socket.connect();
  }

  function handleOnline() {
    if (!active || connected || inFlightAttempt) return;
    clearRetryTimer();
    void runAttempt();
  }

  function bindCoreListeners(s: TypedSocket) {
    const onConnect = () => {
      if (!active || socket !== s) return;
      const wasReconnect = hasConnectedOnce;
      connected = true;
      connectedAt = now();
      hasConnectedOnce = true;
      inFlightAttempt = false;
      needsRefresh = false;
      handshakeRefreshed = false;
      clearRetryTimer();

      if (wasReconnect) {
        for (const listener of [...reconnectListeners]) {
          listener();
        }
      }
    };

    const onDisconnect = (reason: string) => {
      if (!active || socket !== s) return;
      if (reason === 'io client disconnect') return;
      const wasStable = connectedAt !== null && now() - connectedAt >= STABLE_CONNECTION_MS;
      connected = false;
      connectedAt = null;
      inFlightAttempt = false;

      if (reason === 'io server disconnect') {
        needsRefresh = true;
        handshakeRefreshed = false;
      }

      if (wasStable) {
        backoffIndex = 0;
        void runAttempt();
      } else {
        scheduleNextAttempt();
      }
    };

    const onConnectError = () => {
      if (!active || socket !== s) return;
      connected = false;
      connectedAt = null;
      inFlightAttempt = false;

      if (s.active === false) {
        if (handshakeRefreshed) {
          stop();
          return;
        }
        needsRefresh = true;
        void runAttempt();
        return;
      }

      handshakeRefreshed = false;
      scheduleNextAttempt();
    };

    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('connect_error', onConnectError);

    cleanupCoreListeners = () => {
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('connect_error', onConnectError);
    };
  }

  function start() {
    if (active) {
      stop();
    }
    active = true;
    connected = false;
    connectedAt = null;
    hasConnectedOnce = false;
    inFlightAttempt = false;
    backoffIndex = 0;
    needsRefresh = false;
    handshakeRefreshed = false;
    attemptId += 1;

    const s = createSocket();
    socket = s;
    bindCoreListeners(s);
    for (const binding of eventBindings) {
      binding.bind(s);
    }
    windowTarget?.addEventListener('online', handleOnline);

    inFlightAttempt = true;
    s.auth = { token: getAccessToken() };
    s.connect();
  }

  function stop() {
    if (!active && !socket) return;
    active = false;
    connected = false;
    connectedAt = null;
    inFlightAttempt = false;
    needsRefresh = false;
    handshakeRefreshed = false;
    attemptId += 1;
    teardownSocket();
  }

  function on<E extends LiveEventName>(
    event: E,
    handler: ServerToClientEvents[E],
  ): () => void {
    const binding: ListenerBinding = {
      bind: (s) => {
        (s.on as (ev: E, fn: ServerToClientEvents[E]) => TypedSocket).call(s, event, handler);
      },
      unbind: (s) => {
        (s.off as (ev: E, fn: ServerToClientEvents[E]) => TypedSocket).call(s, event, handler);
      },
    };
    eventBindings.add(binding);
    if (socket) {
      binding.bind(socket);
    }
    return () => {
      eventBindings.delete(binding);
      if (socket) {
        binding.unbind(socket);
      }
    };
  }

  function onReconnect(handler: () => void): () => void {
    reconnectListeners.add(handler);
    return () => {
      reconnectListeners.delete(handler);
    };
  }

  return {
    start,
    stop,
    on,
    onReconnect,
  };
}
