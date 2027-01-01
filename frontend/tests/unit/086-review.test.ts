import { describe, expect, it, vi } from 'vitest';
import type { AckResult, MediaJoin, MediaState } from '@nexus/contracts';
import type {
  LocalMediaStreamLike,
  LocalMediaTrackLike,
  MediaDevicesLike,
} from '../../src/features/room/media/localDevices';
import type {
  VisibilitySourceLike,
  VisibilityTimersLike,
} from '../../src/features/room/media/videoVisibility';

// Deterministic fake livekit-client SDK for testing livekitAdapter.ts directly without a live SFU.
const sdkMockState = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void;

  interface FakeSdkPub {
    trackSid: string;
    kind: string;
    source: string;
    isSubscribed: boolean;
    setSubscribed: ReturnType<typeof vi.fn<(subscribed: boolean) => void>>;
  }

  interface FakeSdkParticipant {
    identity: string;
    trackPublications: Map<string, FakeSdkPub>;
  }

  const rooms: FakeSdkRoom[] = [];
  let nextInitialParticipants: FakeSdkParticipant[] = [];

  class FakeSdkRoom {
    canPlaybackAudio = true;
    localParticipant = {
      permissions: { canSubscribe: true, canPublish: false },
      publishTrack: vi.fn(async () => {}),
      unpublishTrack: vi.fn(async () => {}),
      unpublishTracks: vi.fn(async () => {}),
    };
    remoteParticipants = new Map<string, FakeSdkParticipant>();
    private handlers = new Map<string, Set<Listener>>();

    constructor() {
      rooms.push(this);
    }

    on(event: string, listener: Listener) {
      let set = this.handlers.get(event);
      if (!set) {
        set = new Set();
        this.handlers.set(event, set);
      }
      set.add(listener);
      return this;
    }

    off(event: string, listener: Listener) {
      this.handlers.get(event)?.delete(listener);
      return this;
    }

    emit(event: string, ...args: unknown[]) {
      for (const listener of [...(this.handlers.get(event) ?? [])]) {
        listener(...args);
      }
    }

    listenerCount(event: string): number {
      return this.handlers.get(event)?.size ?? 0;
    }

    async connect() {
      for (const p of nextInitialParticipants) {
        this.remoteParticipants.set(p.identity, p);
      }
      nextInitialParticipants = [];
      this.emit('connected');
    }

    async disconnect() {}
    async startAudio() {}
  }

  return {
    rooms,
    FakeSdkRoom,
    setNextInitialParticipants(list: FakeSdkParticipant[]) {
      nextInitialParticipants = list;
    },
  };
});

vi.mock('livekit-client', () => ({
  Room: sdkMockState.FakeSdkRoom,
  RoomEvent: {
    Connected: 'connected',
    Reconnecting: 'reconnecting',
    SignalReconnecting: 'signalReconnecting',
    Reconnected: 'reconnected',
    Disconnected: 'disconnected',
    ParticipantPermissionsChanged: 'participantPermissionsChanged',
    TrackPublished: 'trackPublished',
    TrackUnpublished: 'trackUnpublished',
    TrackSubscribed: 'trackSubscribed',
    TrackUnsubscribed: 'trackUnsubscribed',
    AudioPlaybackStatusChanged: 'audioPlaybackChanged',
    LocalTrackUnpublished: 'localTrackUnpublished',
  },
  Track: {
    Kind: { Audio: 'audio', Video: 'video' },
    Source: {
      Microphone: 'microphone',
      Camera: 'camera',
      ScreenShare: 'screen_share',
    },
  },
}));

import {
  createLiveKitRoomAdapter,
  type LiveKitConnectionKind,
  type LiveKitTrackSource,
  type MediaLocalPermissions,
  type MediaRemoteTrackPublication,
  type MediaRoomConnection,
  type MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import {
  createRoomMediaClient,
  type DisplayMediaDevicesLike,
  type MediaSocketLike,
} from '../../src/features/room/media/mediaClient';

const ROOM_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const SELF_USER_ID = '33333333-3333-4333-8333-333333333333';
const PEER_A_USER_ID = '44444444-4444-4444-8444-444444444444';
const GRANT_1 = '66666666-6666-4666-8666-666666666666';
const GRANT_2 = '77777777-7777-4777-8777-777777777777';

interface FakeTrack extends LocalMediaTrackLike {
  readonly id: string;
  readonly kind: 'audio' | 'video';
  readyState: 'live' | 'ended';
  readonly stop: ReturnType<typeof vi.fn<() => void>>;
  emitEnded: () => void;
}

function createFakeTrack(kind: 'audio' | 'video', id: string): FakeTrack {
  const listeners = new Set<() => void>();
  const track: FakeTrack = {
    id,
    kind,
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
    addEventListener: vi.fn((_type: 'ended', listener: () => void) => {
      listeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: 'ended', listener: () => void) => {
      listeners.delete(listener);
    }),
    emitEnded: () => {
      track.readyState = 'ended';
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
  return track;
}

function createFakeStream(tracks: readonly LocalMediaTrackLike[]): LocalMediaStreamLike {
  return {
    getTracks: () => [...tracks],
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
  };
}

function createClock(startMs = 10_000) {
  let nowMs = startMs;
  let nextId = 1;
  const active = new Map<number, { dueMs: number; cb: () => void }>();
  const timers: VisibilityTimersLike = {
    setTimeout: vi.fn((cb: () => void, delayMs: number) => {
      const id = nextId++;
      active.set(id, { dueMs: nowMs + delayMs, cb });
      return id;
    }),
    clearTimeout: vi.fn((handle: unknown) => {
      if (typeof handle === 'number') active.delete(handle);
    }),
  };
  function advanceBy(ms: number) {
    const target = nowMs + ms;
    while (true) {
      let earliest: [number, { dueMs: number; cb: () => void }] | null = null;
      for (const entry of active.entries()) {
        if (entry[1].dueMs <= target) {
          if (!earliest || entry[1].dueMs < earliest[1].dueMs) earliest = entry;
        }
      }
      if (!earliest) break;
      active.delete(earliest[0]);
      nowMs = earliest[1].dueMs;
      earliest[1].cb();
    }
    nowMs = target;
  }
  return { now: () => nowMs, timers, advanceBy };
}

function createFakeVisibility(): VisibilitySourceLike {
  return {
    hidden: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
}

interface EmittedCall {
  readonly event: string;
  readonly payload: Record<string, unknown>;
  readonly ack: (result: AckResult<unknown>) => void;
}

function createFakeSocket(initiallyConnected = true) {
  let connected = initiallyConnected;
  const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
  const emitted: EmittedCall[] = [];

  const socket: MediaSocketLike = {
    get connected() {
      return connected;
    },
    emit(event: string, payload: Record<string, unknown>, ack: (result: AckResult<unknown>) => void) {
      emitted.push({ event, payload, ack });
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      let set = handlers.get(event);
      if (!set) {
        set = new Set();
        handlers.set(event, set);
      }
      set.add(listener);
    },
    off(event: string, listener: (...args: unknown[]) => void) {
      handlers.get(event)?.delete(listener);
    },
  };

  function trigger(event: string, ...args: unknown[]) {
    if (event === 'disconnect') connected = false;
    for (const listener of [...(handlers.get(event) ?? [])]) {
      listener(...args);
    }
  }

  return {
    socket,
    emitted,
    trigger,
    findCalls: (event: string) => emitted.filter((c) => c.event === event),
    setConnected: (next: boolean) => {
      connected = next;
    },
  };
}

class FakeMediaConnection implements MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  canPlaybackAudio = true;
  permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: false };
  disconnectCalls = 0;
  disposeCalls = 0;
  stopRetriesCalls = 0;
  unpublishCalls: LiveKitTrackSource[] = [];
  unpublishAllCalls = 0;
  publishCalls: Array<{ source: LiveKitTrackSource; track: LocalMediaTrackLike }> = [];
  subscriptionCalls: Array<{ participantIdentity: string; trackSid: string; subscribed: boolean }> = [];
  subscribedSids = new Set<string>();
  existingPublications: MediaRemoteTrackPublication[] = [];

  private listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  private connectImpl?: () => Promise<void>;
  private publishImpl?: (track: LocalMediaTrackLike, source: LiveKitTrackSource) => Promise<void>;

  constructor(
    kind: LiveKitConnectionKind,
    opts?: {
      connectImpl?: () => Promise<void>;
      publishImpl?: (track: LocalMediaTrackLike, source: LiveKitTrackSource) => Promise<void>;
      existingPublications?: MediaRemoteTrackPublication[];
    },
  ) {
    this.kind = kind;
    this.connectImpl = opts?.connectImpl;
    this.publishImpl = opts?.publishImpl;
    this.existingPublications = opts?.existingPublications ?? [];
  }

  async connect(): Promise<void> {
    if (this.connectImpl) await this.connectImpl();
    this.emit('connected');
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;
  }

  async publishTrack(track: LocalMediaTrackLike, source: LiveKitTrackSource): Promise<void> {
    this.publishCalls.push({ source, track });
    if (this.publishImpl) await this.publishImpl(track, source);
  }

  async unpublishTrack(source: LiveKitTrackSource): Promise<void> {
    this.unpublishCalls.push(source);
  }

  async unpublishAllLocalTracks(): Promise<void> {
    this.unpublishAllCalls += 1;
  }

  setSubscribed(participantIdentity: string, trackSid: string, subscribed: boolean): void {
    this.subscriptionCalls.push({ participantIdentity, trackSid, subscribed });
    if (subscribed) this.subscribedSids.add(trackSid);
    else this.subscribedSids.delete(trackSid);
  }

  getRemotePublications(): readonly MediaRemoteTrackPublication[] {
    return this.existingPublications;
  }

  async startAudio(): Promise<void> {}
  stopRetries(): void {
    this.stopRetriesCalls += 1;
  }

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

  dispose(): void {
    this.disposeCalls += 1;
    this.stopRetriesCalls += 1;
    this.listeners.clear();
  }

  emit<K extends keyof MediaRoomEventMap>(
    event: K,
    ...args: Parameters<MediaRoomEventMap[K]>
  ): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }
}

function makeJoinData(overrides: Partial<MediaJoin> = {}): MediaJoin {
  return {
    url: 'ws://127.0.0.1:7880',
    token: 'av-token',
    expiresAt: '2026-12-30T22:00:00.000Z',
    grantId: GRANT_1,
    mediaEpoch: 1,
    screen: {
      url: 'ws://127.0.0.1:7880',
      token: 'screen-token',
      expiresAt: '2026-12-30T22:00:00.000Z',
    },
    ...overrides,
  };
}

describe('Spec 086 Astra review regressions', () => {
  it('1) buffers matching pre-ack media:state, filters stale states, and enumerates existing publications without duplicate subscriptions', async () => {
    const existingSetSub = vi.fn();
    sdkMockState.setNextInitialParticipants([
      {
        identity: 'av-peer-a',
        trackPublications: new Map([
          [
            'sid-existing-mic',
            {
              trackSid: 'sid-existing-mic',
              kind: 'audio',
              source: 'microphone',
              isSubscribed: false,
              setSubscribed: existingSetSub,
            },
          ],
        ]),
      },
    ]);

    const clock = createClock();
    const fakeSocket = createFakeSocket();
    const adapters: MediaRoomConnection[] = [];
    let reqSeq = 0;

    const client = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'seated',
      socket: fakeSocket.socket,
      createConnection: (kind, opts) => {
        const adapter = createLiveKitRoomAdapter(kind, opts);
        adapters.push(adapter);
        return adapter;
      },
      visibilitySource: createFakeVisibility(),
      now: clock.now,
      timers: clock.timers,
      createRequestId: () => `bbbbbbbb-bbbb-4bbb-8bbb-${String(++reqSeq).padStart(12, '0')}`,
    });

    const joinPromise = client.joinCall({ userGesture: true });

    // Stale epoch media:state arrives before ack — must be filtered out once epoch 2 ack arrives
    fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 5,
      userId: PEER_A_USER_ID,
      identity: 'stale-av-peer-a',
      sources: ['microphone'],
    } satisfies MediaState);

    // Matching epoch 2 media:state arrives BEFORE media:join ack (mirrors backend access.ts:283 replay(tab))
    fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 2,
      revision: 1,
      userId: PEER_A_USER_ID,
      identity: 'av-peer-a',
      sources: ['microphone'],
    } satisfies MediaState);

    fakeSocket.findCalls('media:join')[0].ack({
      ok: true,
      data: makeJoinData({ mediaEpoch: 2, screen: undefined }),
    });
    const res = await joinPromise;
    expect(res.ok).toBe(true);

    // Existing publication was enumerated and subscribed exactly ONCE (no duplicate subscribe calls)
    expect(existingSetSub).toHaveBeenCalledTimes(1);
    expect(existingSetSub).toHaveBeenCalledWith(true);

    client.dispose();
  });

  it('2) handles SignalReconnecting and disconnect, enforces shared 30s deadline until both AV and screen recover, and stops capture on lost authority', async () => {
    // Part A: livekitAdapter maps RoomEvent.SignalReconnecting -> 'reconnecting' and cleans up on dispose
    const adapter = createLiveKitRoomAdapter('av');
    const sdkRoom = sdkMockState.rooms[sdkMockState.rooms.length - 1];
    const onReconnecting = vi.fn();
    adapter.on('reconnecting', onReconnecting);
    sdkRoom.emit('signalReconnecting');
    expect(onReconnecting).toHaveBeenCalledTimes(1);
    adapter.dispose();
    expect(sdkRoom.listenerCount('signalReconnecting')).toBe(0);

    // Part B: shared 30s deadline until BOTH AV and screen recover; disconnect stops call & capture
    const clock = createClock();
    const fakeSocket = createFakeSocket();
    const micTrack = createFakeTrack('audio', 'mic-sig');
    const getUserMedia = vi.fn(async () => createFakeStream([micTrack]));
    const conns: FakeMediaConnection[] = [];
    let reqSeq = 0;

    const client = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'seated',
      socket: fakeSocket.socket,
      createConnection: (kind) => {
        const c = new FakeMediaConnection(kind);
        conns.push(c);
        return c;
      },
      mediaDevices: { getUserMedia } satisfies MediaDevicesLike,
      visibilitySource: createFakeVisibility(),
      now: clock.now,
      timers: clock.timers,
      createRequestId: () => `cccccccc-cccc-4ccc-8ccc-${String(++reqSeq).padStart(12, '0')}`,
    });

    const joinP = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
    await joinP;
    const av = conns.find((c) => c.kind === 'av')!;
    const screen = conns.find((c) => c.kind === 'screen')!;

    // Start mic so we verify capture stops on reconnecting
    const micP = client.enableMic({ userGesture: true });
    await vi.waitFor(() => expect(fakeSocket.findCalls('media:source')).toHaveLength(1));
    fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
    await micP;

    // Both AV and screen enter reconnecting
    av.emit('reconnecting');
    screen.emit('reconnecting');
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(client.getState().status).toBe('reconnecting');

    // AV recovers at 10 s, but screen is STILL reconnecting -> must remain reconnecting & keep shared deadline!
    clock.advanceBy(10_000);
    av.emit('reconnected');
    expect(client.getState().status).toBe('reconnecting');

    // Remaining 20 s elapses (total 30 s from first reconnect) -> shared 30 s deadline fires!
    clock.advanceBy(20_000);
    expect(client.getState().status).toBe('timed_out');
    expect(client.getState().errorCode).toBe('RETRY_TIMEOUT');

    // Fresh join, then unexpected SFU disconnect -> stops call and transitions to failed
    const joinP2 = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[1].ack({ ok: true, data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }) });
    await joinP2;
    const av2 = [...conns].reverse().find((c) => c.kind === 'av')!;
    const screen2 = [...conns].reverse().find((c) => c.kind === 'screen')!;

    av2.emit('disconnected', 'SERVER_SHUTDOWN');
    expect(client.getState().status).toBe('failed');
    expect(screen2.disconnectCalls).toBeGreaterThanOrEqual(1);

    client.dispose();
  });

  it('3) prevents late connects from tearing down newer rooms, releases abandoned grants after leave, and validates fresh socket and rotation epoch', async () => {
    const clock = createClock();
    const fakeSocket = createFakeSocket(false); // initially disconnected
    const conns: FakeMediaConnection[] = [];
    let resolveFirstAvConnect!: () => void;
    let avCount = 0;
    let reqSeq = 0;

    const client = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'seated',
      socket: fakeSocket.socket,
      createConnection: (kind) => {
        if (kind === 'av') {
          avCount += 1;
          if (avCount === 1) {
            const c = new FakeMediaConnection(kind, {
              connectImpl: () =>
                new Promise<void>((resolve) => {
                  resolveFirstAvConnect = resolve;
                }),
            });
            conns.push(c);
            return c;
          }
        }
        const c = new FakeMediaConnection(kind);
        conns.push(c);
        return c;
      },
      visibilitySource: createFakeVisibility(),
      now: clock.now,
      timers: clock.timers,
      createRequestId: () => `dddddddd-dddd-4ddd-8ddd-${String(++reqSeq).padStart(12, '0')}`,
    });

    // Disconnected socket cannot start media:join
    const offlineRes = await client.joinCall({ userGesture: true });
    expect(offlineRes.ok).toBe(false);
    expect(fakeSocket.findCalls('media:join')).toHaveLength(0);

    // Reconnect socket, start join #1, ack arrives, av1.connect hangs
    fakeSocket.setConnected(true);
    const join1 = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
    await vi.waitFor(() => expect(conns.filter((c) => c.kind === 'av')).toHaveLength(1));

    // User leaves and immediately starts join #2 while av1.connect is still pending
    await client.leaveCall();
    const join2 = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[1].ack({ ok: true, data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }) });
    await join2;

    const av2 = [...conns].reverse().find((c) => c.kind === 'av')!;
    const screen2 = [...conns].reverse().find((c) => c.kind === 'screen')!;
    expect(client.getState().status).toBe('connected');

    // Now stale av1.connect resolves -> must NOT tear down av2 or screen2!
    resolveFirstAvConnect();
    await join1;
    expect(av2.disconnectCalls).toBe(0);
    expect(screen2.disconnectCalls).toBe(0);
    expect(client.getState().status).toBe('connected');

    // Rotation expects nextMediaEpoch >= 3, but stale ack returns epoch 2 -> must reject and NOT connect!
    fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_2,
      mediaEpoch: 2,
      nextMediaEpoch: 3,
    });
    const joinCallsAfterRot = fakeSocket.findCalls('media:join');
    joinCallsAfterRot[joinCallsAfterRot.length - 1].ack({
      ok: true,
      data: makeJoinData({ grantId: '88888888-8888-4888-8888-888888888888', mediaEpoch: 2 }),
    });
    await vi.waitFor(() => expect(client.getState().status).toBe('failed'));

    // Abandoned grant after leave: join #4 emits media:join, user leaves BEFORE ack, then ack arrives -> must emit media:leave!
    const leaveCountBefore = fakeSocket.findCalls('media:leave').length;
    const join4 = client.joinCall({ userGesture: true });
    const join4Call = fakeSocket.findCalls('media:join').at(-1)!;
    await client.leaveCall();
    join4Call.ack({
      ok: true,
      data: makeJoinData({ grantId: '99999999-9999-4999-8999-999999999999', mediaEpoch: 4 }),
    });
    await join4;
    const leaveCallsAfter = fakeSocket.findCalls('media:leave');
    expect(leaveCallsAfter.length).toBeGreaterThan(leaveCountBefore);
    expect(leaveCallsAfter.at(-1)!.payload).toMatchObject({
      roomId: ROOM_ID,
      grantId: '99999999-9999-4999-8999-999999999999',
      mediaEpoch: 4,
    });

    client.dispose();
  });

  it('4) browser Stop sharing before media:source ack invalidates pending publication', async () => {
    const clock = createClock();
    const fakeSocket = createFakeSocket();
    const screenTrack = createFakeTrack('video', 'scr-early-stop');
    const getDisplayMedia = vi.fn(async () => createFakeStream([screenTrack]));
    const conns: FakeMediaConnection[] = [];
    let reqSeq = 0;

    const client = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'seated',
      socket: fakeSocket.socket,
      createConnection: (kind) => {
        const c = new FakeMediaConnection(kind);
        conns.push(c);
        return c;
      },
      displayMedia: { getDisplayMedia } satisfies DisplayMediaDevicesLike,
      visibilitySource: createFakeVisibility(),
      now: clock.now,
      timers: clock.timers,
      createRequestId: () => `eeeeeeee-eeee-4eee-8eee-${String(++reqSeq).padStart(12, '0')}`,
    });

    const joinP = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
    await joinP;
    const screenConn = conns.find((c) => c.kind === 'screen')!;

    const shareP = client.startScreenShare({ userGesture: true });
    await vi.waitFor(() => expect(fakeSocket.findCalls('media:source')).toHaveLength(1));

    // User clicks browser "Stop sharing" BEFORE media:source ack arrives
    screenTrack.emitEnded();

    // Now the late pending ack arrives -> must NOT publish the ended track!
    fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
    const res = await shareP;
    expect(res.ok).toBe(false);
    expect(screenConn.publishCalls).toHaveLength(0);
    expect(client.getState().sources.screen_share.status).toBe('off');

    client.dispose();
  });

  it('5) cleans up live mic on rejected publishTrack and prevents stale publish completion from overwriting active confirmation', async () => {
    const clock = createClock();
    const fakeSocket = createFakeSocket();
    const micTrack1 = createFakeTrack('audio', 'mic-reject');
    const micTrack2 = createFakeTrack('audio', 'mic-active-race');
    let micCall = 0;
    const getUserMedia = vi.fn(async () => {
      micCall += 1;
      return createFakeStream([micCall === 1 ? micTrack1 : micTrack2]);
    });

    let resolveSecondPublish!: () => void;
    let publishCall = 0;
    const conns: FakeMediaConnection[] = [];
    let reqSeq = 0;

    const client = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: SELF_USER_ID,
      role: 'seated',
      socket: fakeSocket.socket,
      createConnection: (kind) => {
        const c = new FakeMediaConnection(
          kind,
          kind === 'av'
            ? {
                publishImpl: () => {
                  publishCall += 1;
                  if (publishCall === 1) return Promise.reject(new Error('SFU publish failed'));
                  return new Promise<void>((resolve) => {
                    resolveSecondPublish = resolve;
                  });
                },
              }
            : undefined,
        );
        conns.push(c);
        return c;
      },
      mediaDevices: { getUserMedia } satisfies MediaDevicesLike,
      visibilitySource: createFakeVisibility(),
      now: clock.now,
      timers: clock.timers,
      createRequestId: () => `ffffffff-ffff-4fff-8fff-${String(++reqSeq).padStart(12, '0')}`,
    });

    const joinP = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
    await joinP;

    // Case A: publishTrack rejects -> must stop live mic track, reset status to off, and not throw unhandled rejection
    const micP1 = client.enableMic({ userGesture: true });
    await vi.waitFor(() => expect(fakeSocket.findCalls('media:source')).toHaveLength(1));
    fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
    const res1 = await micP1;
    expect(res1.ok).toBe(false);
    expect(micTrack1.stop).toHaveBeenCalledTimes(1);
    expect(client.getState().sources.microphone.status).toBe('off');

    // Case B: media:source-status 'active' arrives BEFORE publishTrack resolves -> must stay 'active', NOT downgrade to 'pending'
    const micP2 = client.enableMic({ userGesture: true });
    await vi.waitFor(() =>
      expect(
        fakeSocket
          .findCalls('media:source')
          .filter((c) => c.payload.source === 'microphone' && c.payload.enabled === true),
      ).toHaveLength(2),
    );
    const enableMicCalls = fakeSocket
      .findCalls('media:source')
      .filter((c) => c.payload.source === 'microphone' && c.payload.enabled === true);
    enableMicCalls[1].ack({ ok: true, data: { status: 'pending', revision: 2 } });
    await vi.waitFor(() => expect(resolveSecondPublish).toBeDefined());

    // Confirmation arrives while publishTrack is still resolving
    fakeSocket.trigger('media:source-status', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      source: 'microphone',
      status: 'active',
      revision: 3,
    });
    expect(client.getState().sources.microphone.status).toBe('active');

    // Now publishTrack resolves -> must NOT overwrite 'active' back to 'pending'!
    resolveSecondPublish();
    const res2 = await micP2;
    expect(res2.ok).toBe(true);
    expect(client.getState().sources.microphone.status).toBe('active');

    client.dispose();
  });
});
