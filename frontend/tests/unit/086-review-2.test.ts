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
  let nextPublishImpl: ((track: unknown, opts: unknown) => Promise<void>) | null = null;

  class FakeSdkRoom {
    canPlaybackAudio = true;
    localParticipant = {
      permissions: { canSubscribe: true, canPublish: false },
      publishTrack: vi.fn((track: unknown, opts: unknown) => {
        if (nextPublishImpl) return nextPublishImpl(track, opts);
        return Promise.resolve();
      }),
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
    setNextPublishImpl(fn: ((track: unknown, opts: unknown) => Promise<void>) | null) {
      nextPublishImpl = fn;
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
}

function createFakeTrack(kind: 'audio' | 'video', id: string): FakeTrack {
  const track: FakeTrack = {
    id,
    kind,
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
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

class TrackAwareFakeConnection implements MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  canPlaybackAudio = true;
  permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: false };
  publishedBySource = new Map<LiveKitTrackSource, LocalMediaTrackLike>();
  unpublishCalls: Array<{ source: LiveKitTrackSource; track?: LocalMediaTrackLike }> = [];
  subscriptionCalls: Array<{ participantIdentity: string; trackSid: string; subscribed: boolean }> = [];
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
    this.publishedBySource.clear();
  }

  async publishTrack(track: LocalMediaTrackLike, source: LiveKitTrackSource): Promise<void> {
    this.publishedBySource.set(source, track);
    if (this.publishImpl) await this.publishImpl(track, source);
  }

  async unpublishTrack(source: LiveKitTrackSource, track?: LocalMediaTrackLike): Promise<void> {
    this.unpublishCalls.push({ source, track });
    const current = this.publishedBySource.get(source);
    if (!track || current === track) {
      this.publishedBySource.delete(source);
    }
  }

  async unpublishAllLocalTracks(): Promise<void> {
    this.publishedBySource.clear();
  }

  setSubscribed(participantIdentity: string, trackSid: string, subscribed: boolean): void {
    this.subscriptionCalls.push({ participantIdentity, trackSid, subscribed });
  }

  getRemotePublications(): readonly MediaRemoteTrackPublication[] {
    return this.existingPublications;
  }

  async startAudio(): Promise<void> {}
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

  dispose(): void {
    this.publishedBySource.clear();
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

function createHarness(opts: {
  mediaDevices?: MediaDevicesLike;
  onCreateConnection?: (kind: LiveKitConnectionKind, index: number) => TrackAwareFakeConnection;
} = {}) {
  const clock = createClock();
  const fakeSocket = createFakeSocket();
  const conns: TrackAwareFakeConnection[] = [];
  let reqSeq = 0;

  const client = createRoomMediaClient({
    roomId: ROOM_ID,
    sessionId: SESSION_ID,
    userId: SELF_USER_ID,
    role: 'seated',
    socket: fakeSocket.socket,
    createConnection: (kind) => {
      const idx = conns.filter((c) => c.kind === kind).length + 1;
      const c = opts.onCreateConnection
        ? opts.onCreateConnection(kind, idx)
        : new TrackAwareFakeConnection(kind);
      conns.push(c);
      return c;
    },
    mediaDevices: opts.mediaDevices,
    visibilitySource: createFakeVisibility(),
    now: clock.now,
    timers: clock.timers,
    createRequestId: () => `11111111-2222-4333-8444-${String(++reqSeq).padStart(12, '0')}`,
  });

  async function joinAndAck(data: MediaJoin = makeJoinData()) {
    const p = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join').at(-1)!.ack({ ok: true, data });
    return p;
  }

  return {
    client,
    clock,
    fakeSocket,
    conns,
    joinAndAck,
    latestConn: (kind: LiveKitConnectionKind) => [...conns].reverse().find((c) => c.kind === kind)!,
  };
}

describe('Spec 086 Round 2 — Opus diagnosis & Astra regressions', () => {
  describe('1) Survivor rejoin vs true terminal exit and seatIntact', () => {
    it('1a) allows survivor rejoin after SFU disconnected', async () => {
      const h = createHarness();
      await h.joinAndAck();
      h.latestConn('av').emit('disconnected', 'ROOM_DELETED');

      h.fakeSocket.trigger('media:rejoin', {
        roomId: ROOM_ID,
        grantId: GRANT_1,
        mediaEpoch: 1,
        nextMediaEpoch: 2,
      });

      expect(h.fakeSocket.findCalls('media:join')).toHaveLength(2);
      h.client.dispose();
    });

    it('1b) allows survivor rejoin after revoked(pending) -> revoked(stopped) and connects with devices off', async () => {
      const h = createHarness();
      await h.joinAndAck();
      h.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: true });
      h.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: false });
      h.fakeSocket.trigger('media:rejoin', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, nextMediaEpoch: 2 });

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
      h.client.dispose();
    });

    it('1c) allows survivor rejoin after disconnected -> revoked(pending) -> revoked(stopped)', async () => {
      const h = createHarness();
      await h.joinAndAck();
      h.latestConn('av').emit('disconnected', 'ROOM_DELETED');
      h.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: true });
      h.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: false });
      h.fakeSocket.trigger('media:rejoin', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, nextMediaEpoch: 2 });

      expect(h.fakeSocket.findCalls('media:join')).toHaveLength(2);
      h.client.dispose();
    });

    it('1d) allows survivor rejoin while av.connect is pending and ignores old connect rejection', async () => {
      let rejectAv1!: (err: Error) => void;
      const h = createHarness({
        onCreateConnection: (kind, idx) =>
          kind === 'av' && idx === 1
            ? new TrackAwareFakeConnection(kind, {
                connectImpl: () =>
                  new Promise<void>((_resolve, reject) => {
                    rejectAv1 = reject;
                  }),
              })
            : new TrackAwareFakeConnection(kind),
      });

      const join1 = h.client.joinCall({ userGesture: true });
      h.fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
      await vi.waitFor(() => expect(rejectAv1).toBeDefined());

      h.fakeSocket.trigger('media:rejoin', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, nextMediaEpoch: 2 });
      expect(h.fakeSocket.findCalls('media:join')).toHaveLength(2);
      h.fakeSocket.findCalls('media:join')[1].ack({ ok: true, data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }) });
      await vi.waitFor(() => expect(h.client.getState().status).toBe('connected'));

      rejectAv1(new Error('old room deleted'));
      await join1;
      expect(h.client.getState().status).toBe('connected');
      expect(h.client.getState().grantId).toBe(GRANT_2);
      h.client.dispose();
    });

    it('1e) never rejoins on explicit exit or loss of authority (leave, member:removed, room:closed, watch-ended, socket loss, 30s timeout, duplicate rejoin)', async () => {
      const cases: Array<{ name: string; terminate: (h: ReturnType<typeof createHarness>) => Promise<void> | void }> = [
        { name: 'leaveCall', terminate: (h) => h.client.leaveCall() },
        {
          name: 'revoked then leaveCall',
          terminate: async (h) => {
            h.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: true });
            h.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: false });
            await h.client.leaveCall();
          },
        },
        {
          name: 'member:removed',
          terminate: (h) => h.fakeSocket.trigger('member:removed', { roomId: ROOM_ID, userId: SELF_USER_ID, reason: 'kicked' }),
        },
        {
          name: 'room:closed',
          terminate: (h) => h.fakeSocket.trigger('room:closed', { roomId: ROOM_ID }),
        },
        {
          name: 'room:watch-ended',
          terminate: (h) => h.fakeSocket.trigger('room:watch-ended', { roomId: ROOM_ID }),
        },
        {
          name: 'socket disconnect',
          terminate: (h) => h.fakeSocket.trigger('disconnect'),
        },
        {
          name: '30s timeout',
          terminate: (h) => {
            h.latestConn('av').emit('reconnecting');
            h.clock.advanceBy(30_000);
          },
        },
      ];

      for (const tc of cases) {
        const h = createHarness();
        await h.joinAndAck();
        await tc.terminate(h);
        h.fakeSocket.trigger('media:rejoin', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, nextMediaEpoch: 2 });
        expect(h.fakeSocket.findCalls('media:join'), tc.name).toHaveLength(1);
        h.client.dispose();
      }

      // Duplicate identical rejoin must not fire a third join
      const hDup = createHarness();
      await hDup.joinAndAck();
      hDup.fakeSocket.trigger('media:rejoin', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, nextMediaEpoch: 2 });
      hDup.fakeSocket.trigger('media:rejoin', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, nextMediaEpoch: 2 });
      expect(hDup.fakeSocket.findCalls('media:join')).toHaveLength(2);
      hDup.client.dispose();
    });

    it('1f) keeps seatIntact false when media:revoked arrives after member:removed', async () => {
      // Order 1: revoked(pending) -> member:removed -> revoked(stopped)
      const h1 = createHarness();
      await h1.joinAndAck();
      h1.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: true });
      h1.fakeSocket.trigger('member:removed', { roomId: ROOM_ID, userId: SELF_USER_ID, reason: 'kicked' });
      h1.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: false });
      expect(h1.client.getState().seatIntact).toBe(false);
      h1.client.dispose();

      // Order 2: member:removed -> revoked(pending)
      const h2 = createHarness();
      await h2.joinAndAck();
      h2.fakeSocket.trigger('member:removed', { roomId: ROOM_ID, userId: SELF_USER_ID, reason: 'kicked' });
      h2.fakeSocket.trigger('media:revoked', { roomId: ROOM_ID, grantId: GRANT_1, mediaEpoch: 1, pending: true });
      expect(h2.client.getState().seatIntact).toBe(false);
      h2.client.dispose();
    });
  });

  describe('2) Retry buffers pre-ack media:state replay', () => {
    for (const endMode of ['disconnected', 'timeout'] as const) {
      it(`buffers epoch 2 pre-ack replay after ${endMode} and subscribes once`, async () => {
        const h = createHarness({
          onCreateConnection: (kind, idx) =>
            kind === 'av' && idx === 2
              ? new TrackAwareFakeConnection(kind, {
                  existingPublications: [
                    {
                      trackSid: 'sid-peer-mic-e2',
                      participantIdentity: 'av-peer-a-e2',
                      kind: 'audio',
                      source: 'microphone',
                      isSubscribed: false,
                    },
                  ],
                })
              : new TrackAwareFakeConnection(kind),
        });

        await h.joinAndAck(makeJoinData({ grantId: GRANT_1, mediaEpoch: 1, screen: undefined }));
        if (endMode === 'disconnected') {
          h.latestConn('av').emit('disconnected', 'SERVER_SHUTDOWN');
        } else {
          h.latestConn('av').emit('reconnecting');
          h.clock.advanceBy(30_000);
        }

        const retryP = h.client.joinCall({ userGesture: true });
        // Pre-ack replay for epoch 2 arrives BEFORE ack
        h.fakeSocket.trigger('media:state', {
          roomId: ROOM_ID,
          sessionId: SESSION_ID,
          mediaEpoch: 2,
          revision: 1,
          userId: PEER_A_USER_ID,
          identity: 'av-peer-a-e2',
          sources: ['microphone'],
        } satisfies MediaState);

        h.fakeSocket.findCalls('media:join').at(-1)!.ack({
          ok: true,
          data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2, screen: undefined }),
        });
        await retryP;

        const av2 = h.latestConn('av');
        const subTrueCalls = av2.subscriptionCalls.filter((c) => c.trackSid === 'sid-peer-mic-e2' && c.subscribed);
        expect(subTrueCalls).toHaveLength(1);
        h.client.dispose();
      });
    }
  });

  describe('3) Late connect cannot revive a timed-out call', () => {
    it('stays timed_out when screen.connect resolves after 30s timeout', async () => {
      let resolveScreen!: () => void;
      const h = createHarness({
        onCreateConnection: (kind) =>
          kind === 'screen'
            ? new TrackAwareFakeConnection(kind, {
                connectImpl: () =>
                  new Promise<void>((resolve) => {
                    resolveScreen = resolve;
                  }),
              })
            : new TrackAwareFakeConnection(kind),
      });

      const joinP = h.client.joinCall({ userGesture: true });
      h.fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
      await vi.waitFor(() => expect(resolveScreen).toBeDefined());

      h.latestConn('av').emit('reconnecting');
      h.clock.advanceBy(30_000);
      expect(h.client.getState().status).toBe('timed_out');

      resolveScreen();
      const res = await joinP;
      expect(res.ok).toBe(false);
      expect(h.client.getState().status).toBe('timed_out');
      expect(h.client.getState().errorCode).toBe('RETRY_TIMEOUT');
      expect((await h.client.enableMic({ userGesture: true })).ok).toBe(false);
      h.client.dispose();
    });
  });

  describe('4) Stale leave never releases a reused grant', () => {
    it('4a-4f) tracks abandoned grant ownership across reuse, error, replacement, leave, and dispose', async () => {
      // 4a: join1 > leave > join2 > ack1(g1) > ack2(g1) => 0 leaves
      {
        const h = createHarness();
        const j1 = h.client.joinCall({ userGesture: true });
        await h.client.leaveCall();
        const j2 = h.client.joinCall({ userGesture: true });
        const [c1, c2] = h.fakeSocket.findCalls('media:join');
        c1.ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
        await j1;
        c2.ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
        await j2;
        expect(h.fakeSocket.findCalls('media:leave')).toHaveLength(0);
        h.client.dispose();
      }

      // 4b: join1 > leave > join2 > ack2(g1) > ack1(g1) => 0 leaves
      {
        const h = createHarness();
        const j1 = h.client.joinCall({ userGesture: true });
        await h.client.leaveCall();
        const j2 = h.client.joinCall({ userGesture: true });
        const [c1, c2] = h.fakeSocket.findCalls('media:join');
        c2.ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
        await j2;
        c1.ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
        await j1;
        expect(h.fakeSocket.findCalls('media:leave')).toHaveLength(0);
        h.client.dispose();
      }

      // 4c: join1 > leave > join2 > ack1(g1) > ack2 error => 1 leave g1
      {
        const h = createHarness();
        const j1 = h.client.joinCall({ userGesture: true });
        await h.client.leaveCall();
        const j2 = h.client.joinCall({ userGesture: true });
        const [c1, c2] = h.fakeSocket.findCalls('media:join');
        c1.ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
        await j1;
        c2.ack({ ok: false, code: 'MEDIA_UNAVAILABLE', message: 'down' });
        await j2;
        const leaves = h.fakeSocket.findCalls('media:leave');
        expect(leaves).toHaveLength(1);
        expect(leaves[0].payload.grantId).toBe(GRANT_1);
        h.client.dispose();
      }

      // 4d: join1 > leave > join2 > ack1(g1) > ack2(g2) => 1 leave g1, none for g2
      {
        const h = createHarness();
        const j1 = h.client.joinCall({ userGesture: true });
        await h.client.leaveCall();
        const j2 = h.client.joinCall({ userGesture: true });
        const [c1, c2] = h.fakeSocket.findCalls('media:join');
        c1.ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
        await j1;
        c2.ack({ ok: true, data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }) });
        await j2;
        const leaves = h.fakeSocket.findCalls('media:leave');
        expect(leaves).toHaveLength(1);
        expect(leaves[0].payload.grantId).toBe(GRANT_1);
        h.client.dispose();
      }

      // 4e: join1 > leave > join2 > ack1(g1) > leave again => 1 leave g1
      {
        const h = createHarness();
        const j1 = h.client.joinCall({ userGesture: true });
        await h.client.leaveCall();
        void h.client.joinCall({ userGesture: true });
        const [c1] = h.fakeSocket.findCalls('media:join');
        c1.ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
        await j1;
        await h.client.leaveCall();
        const leaves = h.fakeSocket.findCalls('media:leave');
        expect(leaves).toHaveLength(1);
        expect(leaves[0].payload.grantId).toBe(GRANT_1);
        h.client.dispose();
      }

      // 4f: join1 > leave > join2 > ack1(g1) > dispose => 1 leave g1
      {
        const h = createHarness();
        const j1 = h.client.joinCall({ userGesture: true });
        await h.client.leaveCall();
        void h.client.joinCall({ userGesture: true });
        const [c1] = h.fakeSocket.findCalls('media:join');
        c1.ack({ ok: true, data: makeJoinData({ grantId: GRANT_1, mediaEpoch: 1 }) });
        await j1;
        h.client.dispose();
        const leaves = h.fakeSocket.findCalls('media:leave');
        expect(leaves).toHaveLength(1);
        expect(leaves[0].payload.grantId).toBe(GRANT_1);
      }
    });
  });

  describe('5) Stale publish (reject & resolve) and livekitAdapter track ownership', () => {
    for (const outcome of ['reject', 'resolve'] as const) {
      it(`5${outcome === 'reject' ? 'a' : 'b'}) late publish1 ${outcome} does not kill newer active mic t2`, async () => {
        const t1 = createFakeTrack('audio', 'mic-t1');
        const t2 = createFakeTrack('audio', 'mic-t2');
        let micIdx = 0;
        const getUserMedia = vi.fn(async () => createFakeStream([++micIdx === 1 ? t1 : t2]));

        let settlePublish1!: { resolve: () => void; reject: (err: Error) => void };
        let pubCount = 0;
        const h = createHarness({
          mediaDevices: { getUserMedia },
          onCreateConnection: (kind) =>
            kind === 'av'
              ? new TrackAwareFakeConnection(kind, {
                  publishImpl: () => {
                    pubCount += 1;
                    if (pubCount === 1) {
                      return new Promise<void>((resolve, reject) => {
                        settlePublish1 = { resolve, reject };
                      });
                    }
                    return Promise.resolve();
                  },
                })
              : new TrackAwareFakeConnection(kind),
        });

        await h.joinAndAck();
        const av = h.latestConn('av');

        const p1 = h.client.enableMic({ userGesture: true });
        await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));
        h.fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
        await vi.waitFor(() => expect(settlePublish1).toBeDefined());

        await h.client.cancelPendingSource('microphone');

        const p2 = h.client.enableMic({ userGesture: true });
        await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(3));
        h.fakeSocket.findCalls('media:source')[2].ack({ ok: true, data: { status: 'pending', revision: 2 } });
        await p2;
        h.fakeSocket.trigger('media:source-status', {
          roomId: ROOM_ID,
          grantId: GRANT_1,
          mediaEpoch: 1,
          source: 'microphone',
          status: 'active',
          revision: 3,
        });
        expect(h.client.getState().sources.microphone.status).toBe('active');

        if (outcome === 'reject') {
          settlePublish1.reject(new Error('stale publish failed'));
        } else {
          settlePublish1.resolve();
        }
        await p1;

        expect(t1.readyState).toBe('ended');
        expect(t2.readyState).toBe('live');
        expect(av.publishedBySource.get('microphone')).toBe(t2);
        expect(h.client.getState().sources.microphone.status).toBe('active');
        const enabledFlags = h.fakeSocket
          .findCalls('media:source')
          .filter((c) => c.payload.source === 'microphone')
          .map((c) => c.payload.enabled);
        expect(enabledFlags).toEqual([true, false, true]);

        h.client.dispose();
      });
    }

    it('5c-5d) livekitAdapter unpublishTrack(source, track) and localTrackUnpublished respect track ownership', async () => {
      let resolvePub1!: () => void;
      let calls = 0;
      sdkMockState.setNextPublishImpl(() => {
        calls += 1;
        if (calls === 1) {
          return new Promise<void>((resolve) => {
            resolvePub1 = resolve;
          });
        }
        return Promise.resolve();
      });

      const adapter = createLiveKitRoomAdapter('av');
      const sdkRoom = sdkMockState.rooms.at(-1)!;
      const t1 = createFakeTrack('audio', 'la-t1');
      const t2 = createFakeTrack('audio', 'la-t2');

      const pub1 = adapter.publishTrack(t1, 'microphone');
      await adapter.unpublishTrack('microphone');
      await adapter.publishTrack(t2, 'microphone');
      resolvePub1();
      await pub1;

      // 5c: explicit unpublishTrack('microphone', t1) hits ONLY t1 and keeps t2 registered
      await adapter.unpublishTrack('microphone', t1);
      expect(sdkRoom.localParticipant.unpublishTrack).toHaveBeenLastCalledWith(t1, true);

      // 5d: stale localTrackUnpublished for t1 does not delete t2; unpublishTrack('microphone') still hits t2
      sdkRoom.emit('localTrackUnpublished', {
        source: 'microphone',
        track: { mediaStreamTrack: t1 },
      });
      await adapter.unpublishTrack('microphone');
      expect(sdkRoom.localParticipant.unpublishTrack).toHaveBeenLastCalledWith(t2, true);

      sdkMockState.setNextPublishImpl(null);
      adapter.dispose();
    });
  });

  describe('Adjacent A1 & A2 — Both AV/screen recovery orders during initial connect', () => {
    it('A1) stays reconnecting when screen.connect resolves while AV is reconnecting', async () => {
      let resolveScreen!: () => void;
      const h = createHarness({
        onCreateConnection: (kind) =>
          kind === 'screen'
            ? new TrackAwareFakeConnection(kind, {
                connectImpl: () =>
                  new Promise<void>((resolve) => {
                    resolveScreen = resolve;
                  }),
              })
            : new TrackAwareFakeConnection(kind),
      });

      const joinP = h.client.joinCall({ userGesture: true });
      h.fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
      await vi.waitFor(() => expect(resolveScreen).toBeDefined());

      h.latestConn('av').emit('reconnecting');
      resolveScreen();
      await joinP;

      expect(h.client.getState().status).toBe('reconnecting');
      h.latestConn('av').emit('reconnected');
      expect(h.client.getState().status).toBe('connected');
      h.client.dispose();
    });

    it('A2) does not become connected when AV recovers before screen.connect finishes', async () => {
      let resolveScreen!: () => void;
      const h = createHarness({
        onCreateConnection: (kind) =>
          kind === 'screen'
            ? new TrackAwareFakeConnection(kind, {
                connectImpl: () =>
                  new Promise<void>((resolve) => {
                    resolveScreen = resolve;
                  }),
              })
            : new TrackAwareFakeConnection(kind),
      });

      const joinP = h.client.joinCall({ userGesture: true });
      h.fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoinData() });
      await vi.waitFor(() => expect(resolveScreen).toBeDefined());

      h.latestConn('av').emit('reconnecting');
      h.latestConn('av').emit('reconnected');
      expect(h.client.getState().status).not.toBe('connected');

      resolveScreen();
      await joinP;
      expect(h.client.getState().status).toBe('connected');
      h.client.dispose();
    });
  });

  describe('Adjacent B1 & B2 — Mic/camera state matches actual live tracks', () => {
    it('B1) double enableMic while active preserves active state and live track (and double previewCamera preserves previewing)', async () => {
      const micTrack = createFakeTrack('audio', 'mic-b1');
      const camTrack = createFakeTrack('video', 'cam-b1');
      const getUserMedia = vi.fn(async (c: { audio: boolean; video: boolean }) =>
        createFakeStream([c.audio ? micTrack : camTrack]),
      );
      const h = createHarness({ mediaDevices: { getUserMedia } });
      await h.joinAndAck();

      const p1 = h.client.enableMic({ userGesture: true });
      await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));
      h.fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
      await p1;
      h.fakeSocket.trigger('media:source-status', {
        roomId: ROOM_ID,
        grantId: GRANT_1,
        mediaEpoch: 1,
        source: 'microphone',
        status: 'active',
        revision: 2,
      });

      const dupMic = await h.client.enableMic({ userGesture: true });
      expect(dupMic.ok).toBe(false);
      expect(micTrack.readyState).toBe('live');
      expect(h.client.getState().sources.microphone.status).toBe('active');

      await h.client.previewCamera({ userGesture: true });
      const dupCam = await h.client.previewCamera({ userGesture: true });
      expect(dupCam.ok).toBe(false);
      expect(camTrack.readyState).toBe('live');
      expect(h.client.getState().sources.camera.status).toBe('previewing');

      h.client.dispose();
    });

    it('B2) stale permission resolving after cancel and newer active mic does not overwrite active state', async () => {
      let resolvePerm1!: (stream: LocalMediaStreamLike) => void;
      const t1 = createFakeTrack('audio', 'mic-stale-perm');
      const t2 = createFakeTrack('audio', 'mic-live-t2');
      let calls = 0;
      const getUserMedia = vi.fn(() => {
        calls += 1;
        if (calls === 1) {
          return new Promise<LocalMediaStreamLike>((resolve) => {
            resolvePerm1 = resolve;
          });
        }
        return Promise.resolve(createFakeStream([t2]));
      });

      const h = createHarness({ mediaDevices: { getUserMedia } });
      await h.joinAndAck();

      const p1 = h.client.enableMic({ userGesture: true });
      await vi.waitFor(() => expect(resolvePerm1).toBeDefined());

      await h.client.cancelPendingSource('microphone');

      const p2 = h.client.enableMic({ userGesture: true });
      await vi.waitFor(() =>
        expect(
          h.fakeSocket
            .findCalls('media:source')
            .filter((c) => c.payload.source === 'microphone' && c.payload.enabled === true),
        ).toHaveLength(1),
      );
      const enableCall = h.fakeSocket
        .findCalls('media:source')
        .find((c) => c.payload.source === 'microphone' && c.payload.enabled === true)!;
      enableCall.ack({ ok: true, data: { status: 'pending', revision: 1 } });
      await p2;
      h.fakeSocket.trigger('media:source-status', {
        roomId: ROOM_ID,
        grantId: GRANT_1,
        mediaEpoch: 1,
        source: 'microphone',
        status: 'active',
        revision: 2,
      });

      // Stale permission 1 now resolves -> t1 stopped, t2 stays live, status stays active!
      resolvePerm1(createFakeStream([t1]));
      await p1;

      expect(t1.readyState).toBe('ended');
      expect(t2.readyState).toBe('live');
      expect(h.client.getState().sources.microphone.status).toBe('active');
      h.client.dispose();
    });
  });
});
