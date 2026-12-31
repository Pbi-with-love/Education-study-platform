import { describe, expect, it, vi } from 'vitest';
import type { AckResult, MediaJoin, MediaState } from '@nexus/contracts';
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
import type { VisibilityTimersLike } from '../../src/features/room/media/videoVisibility';

const ROOM_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const SELF_USER_ID = '33333333-3333-4333-8333-333333333333';
const PEER_USER_ID = '44444444-4444-4444-8444-444444444444';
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

function createFakeClock(startMs = 1_000_000) {
  let currentMs = startMs;
  let nextId = 1;
  const scheduled = new Map<number, { dueMs: number; cb: () => void }>();

  const timers: VisibilityTimersLike = {
    setTimeout(cb, delayMs) {
      const id = nextId++;
      scheduled.set(id, { dueMs: currentMs + Math.max(0, delayMs), cb });
      return id;
    },
    clearTimeout(handle) {
      scheduled.delete(handle as number);
    },
  };

  function advanceBy(deltaMs: number) {
    const targetMs = currentMs + deltaMs;
    while (true) {
      let earliestId: number | null = null;
      let earliestDue = Infinity;
      for (const [id, entry] of scheduled.entries()) {
        if (entry.dueMs <= targetMs && entry.dueMs < earliestDue) {
          earliestDue = entry.dueMs;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const entry = scheduled.get(earliestId)!;
      scheduled.delete(earliestId);
      currentMs = entry.dueMs;
      entry.cb();
    }
    currentMs = targetMs;
  }

  return {
    now: () => currentMs,
    timers,
    advanceBy,
    pendingCount: () => scheduled.size,
  };
}

function createFakeTrack(kind: 'audio' | 'video', id = `${kind}-1`): LocalMediaTrackLike {
  const track: LocalMediaTrackLike = {
    id,
    kind,
    readyState: 'live',
    stop: vi.fn(() => {
      (track as { readyState: 'live' | 'ended' }).readyState = 'ended';
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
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
  remotePublications: MediaRemoteTrackPublication[] = [];
  subscriptionCalls: Array<{ identity: string; trackSid: string; subscribed: boolean }> = [];
  connectCalls = 0;
  disconnectCalls = 0;
  private listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();
  private connectImpl?: () => Promise<void>;
  private startAudioImpl?: () => Promise<void>;

  constructor(
    kind: LiveKitConnectionKind,
    opts?: { connectImpl?: () => Promise<void>; startAudioImpl?: () => Promise<void> },
  ) {
    this.kind = kind;
    this.connectImpl = opts?.connectImpl;
    this.startAudioImpl = opts?.startAudioImpl;
  }

  async connect(): Promise<void> {
    this.connectCalls += 1;
    if (this.connectImpl) {
      await this.connectImpl();
    }
    this.emit('connected');
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;
  }

  async publishTrack(): Promise<void> {}
  async unpublishTrack(): Promise<void> {}
  async unpublishAllLocalTracks(): Promise<void> {}

  setSubscribed(participantIdentity: string, trackSid: string, subscribed: boolean): void {
    this.subscriptionCalls.push({ identity: participantIdentity, trackSid, subscribed });
  }

  getRemotePublications(): readonly MediaRemoteTrackPublication[] {
    return this.remotePublications;
  }

  async startAudio(): Promise<void> {
    if (this.startAudioImpl) {
      await this.startAudioImpl();
    }
    this.canPlaybackAudio = true;
  }

  stopRetries(): void {}

  on<K extends keyof MediaRoomEventMap>(event: K, listener: MediaRoomEventMap[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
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

function createHarness(opts?: {
  onCreateConnection?: (kind: LiveKitConnectionKind, index: number) => FakeRoomConnection;
}) {
  const clock = createFakeClock();
  const fakeSocket = createFakeSocket();
  const getUserMedia = vi.fn(async () => createFakeStream([createFakeTrack('audio')]));
  const connections: FakeRoomConnection[] = [];
  const countByKind: Record<LiveKitConnectionKind, number> = { av: 0, screen: 0 };
  let reqSeq = 0;

  const client = createRoomMediaClient({
    roomId: ROOM_ID,
    sessionId: SESSION_ID,
    userId: SELF_USER_ID,
    role: 'seated',
    socket: fakeSocket,
    mediaDevices: { getUserMedia } as MediaDevicesLike,
    now: clock.now,
    timers: clock.timers,
    createRequestId: () => `req-${++reqSeq}`,
    createConnection: (kind) => {
      countByKind[kind] += 1;
      const conn =
        opts?.onCreateConnection?.(kind, countByKind[kind]) ?? new FakeRoomConnection(kind);
      connections.push(conn);
      return conn;
    },
  });

  async function joinAndAck(data: Partial<MediaJoin> = {}) {
    const promise = client.joinCall({ userGesture: true });
    const calls = fakeSocket.findCalls('media:join');
    calls[calls.length - 1].ack({ ok: true, data: makeJoinData(data) });
    await promise;
  }

  function latest(kind: LiveKitConnectionKind): FakeRoomConnection {
    const matches = connections.filter((c) => c.kind === kind);
    return matches[matches.length - 1]!;
  }

  return { clock, fakeSocket, getUserMedia, connections, client, joinAndAck, latest };
}

describe('Spec 087 — Post-Opus recovery ordering & stale continuation regressions', () => {
  it('U1: AV ROOM_DELETED then screen reconnecting -> reconnected stays reconnecting and blocks mic capture', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av1 = h.latest('av');
    const screen1 = h.latest('screen');

    av1.emit('disconnected', '5');
    screen1.emit('reconnecting');
    screen1.emit('reconnected');

    expect(h.client.getState().status).toBe('reconnecting');
    const micRes = await h.client.enableMic({ userGesture: true });
    expect(micRes.ok).toBe(false);
    expect(h.getUserMedia).toHaveBeenCalledTimes(0);

    h.client.dispose();
  });

  it('U2: screen reconnecting then AV ROOM_DELETED then screen reconnected stays reconnecting and blocks mic capture', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av1 = h.latest('av');
    const screen1 = h.latest('screen');

    screen1.emit('reconnecting');
    av1.emit('disconnected', '5');
    screen1.emit('reconnected');

    expect(h.client.getState().status).toBe('reconnecting');
    const micRes = await h.client.enableMic({ userGesture: true });
    expect(micRes.ok).toBe(false);
    expect(h.getUserMedia).toHaveBeenCalledTimes(0);

    h.client.dispose();
  });

  it('U3: AV loss at t=0 with screen blip at 10-12 s preserves the single 30 s recovery timer', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av1 = h.latest('av');
    const screen1 = h.latest('screen');

    av1.emit('disconnected', '5');
    h.clock.advanceBy(10_000);
    screen1.emit('reconnecting');
    h.clock.advanceBy(2_000);
    screen1.emit('reconnected');

    h.clock.advanceBy(17_999); // t = 29,999 ms
    expect(h.client.getState().status).toBe('reconnecting');

    h.clock.advanceBy(1); // t = 30,000 ms
    expect(h.client.getState().status).toBe('timed_out');
    expect(h.client.getState().errorCode).toBe('RETRY_TIMEOUT');

    h.client.dispose();
  });

  it('U4: after U1, private media:rejoin connects on grant 2 with devices off and stays connected after 60 s', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av1 = h.latest('av');
    const screen1 = h.latest('screen');

    av1.emit('disconnected', '5');
    screen1.emit('reconnecting');
    screen1.emit('reconnected');

    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(2);
    h.fakeSocket.findCalls('media:join')[1].ack({
      ok: true,
      data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }),
    });

    await vi.waitFor(() => expect(h.client.getState().status).toBe('connected'));
    expect(h.client.getState().grantId).toBe(GRANT_2);
    expect(h.client.getState().sources.microphone.status).toBe('off');
    expect(h.client.getState().sources.camera.status).toBe('off');
    expect(h.client.getState().sources.screen_share.status).toBe('off');

    h.clock.advanceBy(60_000);
    expect(h.client.getState().status).toBe('connected');
    expect(h.client.getState().grantId).toBe(GRANT_2);

    h.client.dispose();
  });

  it('U5: after U1 (recovered screen blip), revoked(true)->revoked(false)->media:rejoin still auto-rejoins without MEDIA_UNAVAILABLE', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av1 = h.latest('av');
    const screen1 = h.latest('screen');

    av1.emit('disconnected', '5');
    screen1.emit('reconnecting');
    screen1.emit('reconnected');

    h.fakeSocket.trigger('media:revoked', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      pending: true,
    });
    h.fakeSocket.trigger('media:revoked', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      pending: false,
    });
    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });

    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(2);
    expect(h.client.getState().errorCode).not.toBe('MEDIA_UNAVAILABLE');
    h.fakeSocket.findCalls('media:join')[1].ack({
      ok: true,
      data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }),
    });
    await vi.waitFor(() => expect(h.client.getState().status).toBe('connected'));
    expect(h.client.getState().grantId).toBe(GRANT_2);

    h.client.dispose();
  });

  it('U6: initial join race — AV ROOM_DELETED while screen.connect is pending never marks connected or ingests stale AV publications and times out at 30 s', async () => {
    const screenConnectDeferred = createDeferred<void>();
    const h = createHarness({
      onCreateConnection: (kind, idx) => {
        if (kind === 'av' && idx === 1) {
          const av = new FakeRoomConnection(kind);
          av.permissions = { canSubscribe: true, canPublish: false };
          av.remotePublications = [
            {
              trackSid: 'stale-av-track',
              participantIdentity: 'peer-av-1',
              kind: 'audio',
              source: 'microphone',
              isSubscribed: false,
            },
          ];
          return av;
        }
        if (kind === 'screen' && idx === 1) {
          return new FakeRoomConnection(kind, {
            connectImpl: () => screenConnectDeferred.promise,
          });
        }
        return new FakeRoomConnection(kind);
      },
    });

    h.client.setVisibleRemoteUsers([PEER_USER_ID]);
    const joinPromise = h.client.joinCall({ userGesture: true });
    h.fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });

    await vi.waitFor(() => expect(h.connections.some((c) => c.kind === 'screen')).toBe(true));
    const av1 = h.latest('av');

    h.fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 1,
      userId: PEER_USER_ID,
      identity: 'peer-av-1',
      sources: ['microphone'],
    } satisfies MediaState);

    // AV room deleted while screen.connect is still pending
    av1.emit('disconnected', '5');
    screenConnectDeferred.resolve();
    await joinPromise;

    expect(h.client.getState().status).not.toBe('connected');
    expect(h.client.getState().canSubscribeAv).toBe(false);
    expect(av1.subscriptionCalls).toHaveLength(0);

    h.clock.advanceBy(30_000);
    expect(h.client.getState().status).toBe('timed_out');
    expect(h.client.getState().errorCode).toBe('RETRY_TIMEOUT');

    h.client.dispose();
  });

  it('U7: U6 with media:rejoin arriving before held screen.connect resolves stays connected on grant 2', async () => {
    const screenConnectDeferred = createDeferred<void>();
    const h = createHarness({
      onCreateConnection: (kind, idx) =>
        kind === 'screen' && idx === 1
          ? new FakeRoomConnection(kind, { connectImpl: () => screenConnectDeferred.promise })
          : new FakeRoomConnection(kind),
    });

    const join1 = h.client.joinCall({ userGesture: true });
    h.fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
    await vi.waitFor(() => expect(h.connections.some((c) => c.kind === 'screen')).toBe(true));

    h.latest('av').emit('disconnected', '5');
    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(2);
    h.fakeSocket.findCalls('media:join')[1].ack({
      ok: true,
      data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }),
    });

    await vi.waitFor(() => expect(h.client.getState().status).toBe('connected'));
    screenConnectDeferred.resolve();
    await join1;

    expect(h.client.getState().status).toBe('connected');
    expect(h.client.getState().grantId).toBe(GRANT_2);

    h.client.dispose();
  });

  it('U8: AV reconnecting then AV ROOM_DELETED then screen blip stays reconnecting', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av1 = h.latest('av');
    const screen1 = h.latest('screen');

    av1.emit('reconnecting');
    av1.emit('disconnected', '5');
    screen1.emit('reconnecting');
    screen1.emit('reconnected');

    expect(h.client.getState().status).toBe('reconnecting');
    h.client.dispose();
  });

  it('U9: after rejoin, stale events from old AV and old screen do not disrupt grant 2 or arm timers', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const oldAv = h.latest('av');
    const oldScreen = h.latest('screen');

    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });
    h.fakeSocket.findCalls('media:join')[1].ack({
      ok: true,
      data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }),
    });
    await vi.waitFor(() => expect(h.client.getState().status).toBe('connected'));

    oldAv.emit('reconnecting');
    oldAv.emit('reconnected');
    oldAv.emit('disconnected', '5');
    oldScreen.emit('reconnecting');
    oldScreen.emit('reconnected');
    oldScreen.emit('disconnected', 'SIGNAL_CLOSE');

    expect(h.client.getState().status).toBe('connected');
    expect(h.client.getState().grantId).toBe(GRANT_2);
    expect(h.clock.pendingCount()).toBe(0);

    h.client.dispose();
  });

  it('U10: resumeAudio resolves false without throwing when AV is deleted while startAudio is pending', async () => {
    const startAudioDeferred = createDeferred<void>();
    const h = createHarness({
      onCreateConnection: (kind, idx) =>
        kind === 'av' && idx === 1
          ? new FakeRoomConnection(kind, { startAudioImpl: () => startAudioDeferred.promise })
          : new FakeRoomConnection(kind),
    });

    await h.joinAndAck();
    const av1 = h.latest('av');

    const resumePromise = h.client.resumeAudio({ userGesture: true });
    av1.emit('disconnected', '5');
    startAudioDeferred.resolve();

    await expect(resumePromise).resolves.toBe(false);
    h.client.dispose();
  });

  it('U11: after U1, explicit leaveCall followed by media:rejoin stays idle with no second join', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av1 = h.latest('av');
    const screen1 = h.latest('screen');

    av1.emit('disconnected', '5');
    screen1.emit('reconnecting');
    screen1.emit('reconnected');

    await h.client.leaveCall();
    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });

    expect(h.client.getState().status).toBe('idle');
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(1);
    h.client.dispose();
  });
});
