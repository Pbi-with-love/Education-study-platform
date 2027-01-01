import { describe, expect, it, vi } from 'vitest';
import type { AckResult, MediaJoin } from '@nexus/contracts';
import type {
  LiveKitConnectionKind,
  MediaLocalPermissions,
  MediaRemoteTrackPublication,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import type {
  LocalMediaStreamLike,
  LocalMediaTrackLike,
  MediaDevicesLike,
} from '../../src/features/room/media/localDevices';
import {
  createRoomMediaClient,
  type MediaSocketLike,
} from '../../src/features/room/media/mediaClient';

const ROOM_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const SELF_USER_ID = '33333333-3333-4333-8333-333333333333';
const GRANT_1 = '55555555-5555-4555-8555-555555555555';
const GRANT_2 = '66666666-6666-4666-8666-666666666666';

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakeTrack(kind: 'audio' | 'video', id = `${kind}-1`): LocalMediaTrackLike {
  const endedListeners = new Set<() => void>();
  const track: LocalMediaTrackLike = {
    id,
    kind,
    readyState: 'live',
    stop: vi.fn(() => {
      (track as { readyState: 'live' | 'ended' }).readyState = 'ended';
    }),
    addEventListener: vi.fn((_type: 'ended', listener: () => void) => {
      endedListeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: 'ended', listener: () => void) => {
      endedListeners.delete(listener);
    }),
  };
  return track;
}

function createFakeStream(tracks: LocalMediaTrackLike[]): LocalMediaStreamLike {
  return { getTracks: () => tracks };
}

interface EmittedCall {
  event: string;
  payload: Record<string, unknown>;
  ack: (result: AckResult<unknown>) => void;
}

function createFakeSocket(): MediaSocketLike & {
  connected: boolean;
  calls: EmittedCall[];
  findCalls(event: string): EmittedCall[];
  trigger(event: string, ...args: unknown[]): void;
} {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const calls: EmittedCall[] = [];
  return {
    connected: true,
    calls,
    emit(event, payload, ack) {
      calls.push({ event, payload, ack });
    },
    on(event, listener) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener);
    },
    off(event, listener) {
      listeners.get(event)?.delete(listener);
    },
    findCalls(event) {
      return calls.filter((c) => c.event === event);
    },
    trigger(event, ...args) {
      for (const listener of [...(listeners.get(event) ?? [])]) {
        listener(...args);
      }
    },
  };
}

class FakeRoomConnection implements MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  canPlaybackAudio = true;
  permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: true };
  connectCalls: Array<{ url: string; token: string }> = [];
  disconnectCalls = 0;
  subscriptionCalls: Array<{ identity: string; trackSid: string; subscribed: boolean }> = [];
  private listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();
  private disconnectImpl?: () => Promise<void>;

  constructor(kind: LiveKitConnectionKind, opts?: { disconnectImpl?: () => Promise<void> }) {
    this.kind = kind;
    this.disconnectImpl = opts?.disconnectImpl;
  }

  async connect(url: string, token: string): Promise<void> {
    this.connectCalls.push({ url, token });
    this.emit('connected');
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;
    if (this.disconnectImpl) {
      await this.disconnectImpl();
    }
  }

  async publishTrack(): Promise<void> {}
  async unpublishTrack(): Promise<void> {}
  async unpublishAllLocalTracks(): Promise<void> {}

  setSubscribed(participantIdentity: string, trackSid: string, subscribed: boolean): void {
    this.subscriptionCalls.push({ identity: participantIdentity, trackSid, subscribed });
  }

  getRemotePublications(): readonly MediaRemoteTrackPublication[] {
    return [];
  }

  async startAudio(): Promise<void> {}
  stopRetries(): void {}

  on<K extends keyof MediaRoomEventMap>(event: K, listener: MediaRoomEventMap[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      listenersSafeAdd(this.listeners, event, set);
    }
    set.add(listener as (...args: unknown[]) => void);
    return () => {
      set?.delete(listener as (...args: unknown[]) => void);
    };
  }

  emit<K extends keyof MediaRoomEventMap>(event: K, ...args: Parameters<MediaRoomEventMap[K]>): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  dispose(): void {
    this.listeners.clear();
  }
}

function listenersSafeAdd(
  map: Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>,
  key: keyof MediaRoomEventMap,
  set: Set<(...args: unknown[]) => void>,
) {
  map.set(key, set);
}

function makeJoinData(overrides: Partial<MediaJoin> = {}): MediaJoin {
  return {
    url: 'ws://127.0.0.1:7880',
    token: 'av-jwt',
    expiresAt: '2026-12-31T08:00:00.000Z',
    mediaEpoch: 1,
    grantId: GRANT_1,
    screen: {
      url: 'ws://127.0.0.1:7880',
      token: 'screen-jwt',
      expiresAt: '2026-12-31T08:00:00.000Z',
    },
    ...overrides,
  };
}

describe('Spec 087 — Live recovery unit regressions', () => {
  it('SFU outage and restart: exposes explicit same-tab retry with devices off instead of staying pending or silently auto-rejoining', async () => {
    const micTrack = createFakeTrack('audio', 'mic-outage');
    const getUserMedia = vi.fn(async () => createFakeStream([micTrack]));
    const fakeSocket = createFakeSocket();
    const connections: FakeRoomConnection[] = [];
    let reqSeq = 0;

    const client = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'seated',
      socket: fakeSocket,
      mediaDevices: { getUserMedia } as MediaDevicesLike,
      createRequestId: () => `req-${++reqSeq}`,
      createConnection: (kind) => {
        const conn = new FakeRoomConnection(kind);
        connections.push(conn);
        return conn;
      },
    });

    const joinPromise = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
    await joinPromise;

    // Enable mic before outage
    const micPromise = client.enableMic({ userGesture: true });
    await vi.waitFor(() => expect(fakeSocket.findCalls('media:source')).toHaveLength(1));
    fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'active', revision: 1 } });
    await micPromise;
    expect(client.getState().sources.microphone.status).toBe('active');

    // SFU killed: LiveKit emits reconnecting, backend emits media:revoked(pending: true)
    const av1 = connections.find((c) => c.kind === 'av')!;
    av1.emit('reconnecting');
    expect(micTrack.stop).toHaveBeenCalledTimes(1);

    fakeSocket.trigger('media:revoked', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      pending: true,
    });
    expect(client.getState().revocationPending).toBe(true);
    expect(client.getState().seatIntact).toBe(true);

    // SFU restarts: backend completes rotation and emits revoked(pending: false) + media:rejoin
    fakeSocket.trigger('media:revoked', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      pending: false,
    });
    fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });

    // Must offer explicit same-tab retry (failed/MEDIA_UNAVAILABLE, revocationPending=false), NOT auto-rejoin
    expect(fakeSocket.findCalls('media:join')).toHaveLength(1);
    expect(client.getState().revocationPending).toBe(false);
    expect(client.getState().status).toBe('failed');
    expect(client.getState().errorCode).toBe('MEDIA_UNAVAILABLE');
    expect(client.getState().seatIntact).toBe(true);

    // Explicit same-tab retry connects on new epoch with devices off and zero new captures
    const retryPromise = client.joinCall({ userGesture: true });
    expect(fakeSocket.findCalls('media:join')).toHaveLength(2);
    fakeSocket.findCalls('media:join')[1].ack({
      ok: true,
      data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }),
    });
    await retryPromise;

    expect(client.getState().status).toBe('connected');
    expect(client.getState().mediaEpoch).toBe(2);
    expect(client.getState().sources.microphone.status).toBe('off');
    expect(client.getState().sources.camera.status).toBe('off');
    expect(client.getState().sources.screen_share.status).toBe('off');
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    client.dispose();
  });

  it('Watch lock: keeps carried screen connection intact on av ROOM_DELETED and awaits old screen disconnect before connecting replacement screen', async () => {
    const micTrack = createFakeTrack('audio', 'mic-watch-lock');
    const getUserMedia = vi.fn(async () => createFakeStream([micTrack]));
    const fakeSocket = createFakeSocket();
    const screenDisconnectDeferred = createDeferred<void>();
    const connections: FakeRoomConnection[] = [];
    let screenCount = 0;

    const client = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'seated',
      socket: fakeSocket,
      mediaDevices: { getUserMedia } as MediaDevicesLike,
      createConnection: (kind) => {
        if (kind === 'screen') {
          screenCount += 1;
          const conn = new FakeRoomConnection(
            kind,
            screenCount === 1 ? { disconnectImpl: () => screenDisconnectDeferred.promise } : undefined,
          );
          connections.push(conn);
          return conn;
        }
        const conn = new FakeRoomConnection(kind);
        connections.push(conn);
        return conn;
      },
    });

    const join1 = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
    await join1;

    const av1 = connections.find((c) => c.kind === 'av')!;
    const screen1 = connections.find((c) => c.kind === 'screen')!;

    // Enable mic before Watch lock
    const micPromise = client.enableMic({ userGesture: true });
    await vi.waitFor(() => expect(fakeSocket.findCalls('media:source')).toHaveLength(1));
    fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'active', revision: 1 } });
    await micPromise;

    // Watch lock deletes only the main/av LiveKit room (DisconnectReason.ROOM_DELETED = 5)
    av1.emit('disconnected', '5');

    // Capture must stop immediately, but carried screen connection must NOT be torn down prematurely
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(screen1.disconnectCalls).toBe(0);
    expect(client.getState().status).not.toBe('revoked');

    // Private media:rejoin arrives for surviving seated caller
    fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });

    expect(screen1.disconnectCalls).toBe(1);
    expect(fakeSocket.findCalls('media:join')).toHaveLength(2);

    // Backend acks with epoch 2 and carried screen room
    fakeSocket.findCalls('media:join')[1].ack({
      ok: true,
      data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }),
    });

    // Give microtasks a chance to flush: new screen connection must NOT connect before old screen disconnect finishes
    await Promise.resolve();
    await Promise.resolve();
    const screenConnsBeforeResolve = connections.filter((c) => c.kind === 'screen');
    const newScreenConnectedEarly = screenConnsBeforeResolve
      .slice(1)
      .some((c) => c.connectCalls.length > 0);
    expect(newScreenConnectedEarly).toBe(false);

    // Resolve old screen disconnect -> replacement av + screen connect cleanly with devices off
    screenDisconnectDeferred.resolve();
    await vi.waitFor(() => expect(client.getState().status).toBe('connected'));
    expect(client.getState().grantId).toBe(GRANT_2);
    expect(client.getState().mediaEpoch).toBe(2);
    expect(client.getState().sources.microphone.status).toBe('off');
    expect(client.getState().sources.camera.status).toBe('off');
    expect(client.getState().sources.screen_share.status).toBe('off');
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    client.dispose();
  });

  it('Watch lock safety: never reconnects revoked watchers or explicit leavers on media:rejoin', async () => {
    // 1. Revoked watcher
    const watchSocket = createFakeSocket();
    const watchClient = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'watch',
      socket: watchSocket,
      createConnection: (kind) => new FakeRoomConnection(kind),
    });

    const watchJoin = watchClient.joinCall({ userGesture: true });
    watchSocket.findCalls('media:join')[0].ack({
      ok: true,
      data: { ...makeJoinData(), screen: undefined },
    });
    await watchJoin;

    watchSocket.trigger('room:watch-ended', { roomId: ROOM_ID });
    watchSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });
    expect(watchSocket.findCalls('media:join')).toHaveLength(1);
    watchClient.dispose();

    // 2. Explicit leaver
    const leaveSocket = createFakeSocket();
    const leaveClient = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'seated',
      socket: leaveSocket,
      createConnection: (kind) => new FakeRoomConnection(kind),
    });

    const seatedJoin = leaveClient.joinCall({ userGesture: true });
    leaveSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
    await seatedJoin;

    await leaveClient.leaveCall();
    leaveSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });
    expect(leaveSocket.findCalls('media:join')).toHaveLength(1);
    expect(leaveClient.getState().status).toBe('idle');
    leaveClient.dispose();
  });
});
