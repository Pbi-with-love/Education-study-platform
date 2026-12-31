import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type {
  AckResult,
  MediaJoin,
  MediaState,
} from '@nexus/contracts';
import type {
  LocalMediaStreamLike,
  LocalMediaTrackLike,
  MediaDevicesLike,
} from '../../src/features/room/media/localDevices';
import type {
  VisibilitySourceLike,
  VisibilityTimersLike,
} from '../../src/features/room/media/videoVisibility';
import {
  createBoundedReconnectPolicy,
  type LiveKitConnectionKind,
  type LiveKitTrackSource,
  type MediaLocalPermissions,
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
const PEER_B_USER_ID = '55555555-5555-4555-8555-555555555555';
const GRANT_1 = '66666666-6666-4666-8666-666666666666';
const GRANT_2 = '77777777-7777-4777-8777-777777777777';

interface FakeTrack extends LocalMediaTrackLike {
  readonly id: string;
  readonly kind: 'audio' | 'video';
  readyState: 'live' | 'ended';
  readonly stop: ReturnType<typeof vi.fn<() => void>>;
  emitEnded: () => void;
  listenerCount: () => number;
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
    listenerCount: () => listeners.size,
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
      if (typeof handle === 'number') {
        active.delete(handle);
      }
    }),
  };

  function advanceBy(ms: number) {
    const target = nowMs + ms;
    while (true) {
      let earliest: [number, { dueMs: number; cb: () => void }] | null = null;
      for (const entry of active.entries()) {
        if (entry[1].dueMs <= target) {
          if (!earliest || entry[1].dueMs < earliest[1].dueMs) {
            earliest = entry;
          }
        }
      }
      if (!earliest) break;
      active.delete(earliest[0]);
      nowMs = earliest[1].dueMs;
      earliest[1].cb();
    }
    nowMs = target;
  }

  return {
    now: () => nowMs,
    timers,
    advanceBy,
    activeTimerCount: () => active.size,
  };
}

function createFakeVisibility(initialHidden = false) {
  let hidden = initialHidden;
  const listeners = new Set<() => void>();
  const source: VisibilitySourceLike = {
    get hidden() {
      return hidden;
    },
    addEventListener: vi.fn((_type: 'visibilitychange', listener: () => void) => {
      listeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: 'visibilitychange', listener: () => void) => {
      listeners.delete(listener);
    }),
  };
  return {
    source,
    setHidden(next: boolean) {
      hidden = next;
      for (const listener of [...listeners]) {
        listener();
      }
    },
    listenerCount: () => listeners.size,
  };
}

interface EmittedCall {
  readonly event: string;
  readonly payload: Record<string, unknown>;
  readonly ack: (result: AckResult<unknown>) => void;
}

function createFakeSocket() {
  let connected = true;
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
  } as MediaSocketLike;

  function trigger(event: string, ...args: unknown[]) {
    if (event === 'disconnect') {
      connected = false;
    }
    for (const listener of [...(handlers.get(event) ?? [])]) {
      listener(...args);
    }
  }

  function listenerCount(event?: string): number {
    if (event) return handlers.get(event)?.size ?? 0;
    let total = 0;
    for (const set of handlers.values()) total += set.size;
    return total;
  }

  function findCalls(event: string) {
    return emitted.filter((c) => c.event === event);
  }

  function setConnected(next: boolean) {
    connected = next;
  }

  return { socket, emitted, trigger, listenerCount, findCalls, setConnected };
}

class FakeMediaConnection implements MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  readonly maxRetryDurationMs: number;
  readonly shouldRetry: () => boolean;
  canPlaybackAudio = true;
  permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: false };

  connectCalls: Array<{ url: string; token: string; options: { autoSubscribe: false } }> = [];
  disconnectCalls = 0;
  disposeCalls = 0;
  stopRetriesCalls = 0;
  startAudioCalls = 0;
  publishedTracks = new Map<LiveKitTrackSource, LocalMediaTrackLike>();
  publishCalls: Array<{ source: LiveKitTrackSource; track: LocalMediaTrackLike }> = [];
  unpublishCalls: LiveKitTrackSource[] = [];
  unpublishAllCalls = 0;
  subscriptionCalls: Array<{ participantIdentity: string; trackSid: string; subscribed: boolean }> = [];
  subscribedSids = new Set<string>();
  disposed = false;

  private listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  private connectImpl?: (
    url: string,
    token: string,
    options: { autoSubscribe: false },
  ) => Promise<void>;

  constructor(
    kind: LiveKitConnectionKind,
    opts: { maxRetryDurationMs: number; shouldRetry: () => boolean },
    connectImpl?: (url: string, token: string, options: { autoSubscribe: false }) => Promise<void>,
  ) {
    this.kind = kind;
    this.maxRetryDurationMs = opts.maxRetryDurationMs;
    this.shouldRetry = opts.shouldRetry;
    this.connectImpl = connectImpl;
  }

  async connect(url: string, token: string, options: { autoSubscribe: false }): Promise<void> {
    this.connectCalls.push({ url, token, options });
    if (this.connectImpl) {
      await this.connectImpl(url, token, options);
    }
    this.emit('connected');
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;
    this.publishedTracks.clear();
    this.subscribedSids.clear();
  }

  async publishTrack(track: LocalMediaTrackLike, source: LiveKitTrackSource): Promise<void> {
    this.publishCalls.push({ source, track });
    this.publishedTracks.set(source, track);
  }

  async unpublishTrack(source: LiveKitTrackSource): Promise<void> {
    this.unpublishCalls.push(source);
    this.publishedTracks.delete(source);
  }

  async unpublishAllLocalTracks(): Promise<void> {
    this.unpublishAllCalls += 1;
    this.publishedTracks.clear();
  }

  setSubscribed(participantIdentity: string, trackSid: string, subscribed: boolean): void {
    this.subscriptionCalls.push({ participantIdentity, trackSid, subscribed });
    if (subscribed) {
      this.subscribedSids.add(trackSid);
    } else {
      this.subscribedSids.delete(trackSid);
    }
  }

  async startAudio(): Promise<void> {
    this.startAudioCalls += 1;
    this.canPlaybackAudio = true;
    this.emit('audioPlaybackStatusChanged', true);
  }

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
    this.disposed = true;
    this.disposeCalls += 1;
    this.stopRetriesCalls += 1;
    this.listeners.clear();
    this.publishedTracks.clear();
    this.subscribedSids.clear();
  }

  emit<K extends keyof MediaRoomEventMap>(
    event: K,
    ...args: Parameters<MediaRoomEventMap[K]>
  ): void {
    if (event === 'participantPermissionsChanged') {
      this.permissions = args[0] as MediaLocalPermissions;
    }
    if (event === 'audioPlaybackStatusChanged') {
      this.canPlaybackAudio = args[0] as boolean;
    }
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  listenerCount(): number {
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }
}

function makeJoinData(overrides: Partial<MediaJoin> = {}): MediaJoin {
  return {
    url: 'ws://127.0.0.1:7880',
    token: 'secret-av-jwt-token-do-not-persist',
    expiresAt: '2026-12-30T22:00:00.000Z',
    grantId: GRANT_1,
    mediaEpoch: 1,
    screen: {
      url: 'ws://127.0.0.1:7880',
      token: 'secret-screen-jwt-token-do-not-persist',
      expiresAt: '2026-12-30T22:00:00.000Z',
    },
    ...overrides,
  };
}

function createHarness(options: {
  role?: 'seated' | 'watch';
  initialPermissions?: { av?: MediaLocalPermissions; screen?: MediaLocalPermissions };
  connectImpl?: (
    kind: LiveKitConnectionKind,
    url: string,
    token: string,
    options: { autoSubscribe: false },
  ) => Promise<void>;
  rememberedSettings?: { micOn?: boolean; cameraOn?: boolean };
  mediaDevices?: MediaDevicesLike | null;
  displayMedia?: DisplayMediaDevicesLike | null;
  initialHidden?: boolean;
} = {}) {
  const clock = createClock();
  const visibility = createFakeVisibility(options.initialHidden ?? false);
  const fakeSocket = createFakeSocket();
  const connections: FakeMediaConnection[] = [];
  let reqSeq = 0;

  const createConnection = vi.fn(
    (kind: LiveKitConnectionKind, opts: { maxRetryDurationMs: number; shouldRetry: () => boolean }) => {
      const conn = new FakeMediaConnection(
        kind,
        opts,
        options.connectImpl
          ? (url, token, connectOpts) => options.connectImpl!(kind, url, token, connectOpts)
          : undefined,
      );
      if (kind === 'av' && options.initialPermissions?.av) {
        conn.permissions = options.initialPermissions.av;
      }
      if (kind === 'screen' && options.initialPermissions?.screen) {
        conn.permissions = options.initialPermissions.screen;
      }
      connections.push(conn);
      return conn;
    },
  );

  const client = createRoomMediaClient({
    roomId: ROOM_ID,
    sessionId: SESSION_ID,
    userId: SELF_USER_ID,
    role: options.role ?? 'seated',
    socket: fakeSocket.socket,
    createConnection,
    mediaDevices: options.mediaDevices,
    displayMedia: options.displayMedia,
    visibilitySource: visibility.source,
    now: clock.now,
    timers: clock.timers,
    createRequestId: () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++reqSeq).padStart(12, '0')}`,
    rememberedSettings: options.rememberedSettings,
  });

  async function joinAndAck(joinData: MediaJoin = makeJoinData()) {
    const promise = client.joinCall({ userGesture: true });
    const calls = fakeSocket.findCalls('media:join');
    const latest = calls[calls.length - 1];
    latest.ack({ ok: true, data: joinData });
    return promise;
  }

  return {
    client,
    clock,
    visibility,
    fakeSocket,
    connections,
    createConnection,
    joinAndAck,
    latestConnection: (kind: LiveKitConnectionKind) =>
      [...connections].reverse().find((c) => c.kind === kind),
  };
}

function makeDomError(name: string): Error {
  const err = new Error(name);
  err.name = name;
  return err;
}

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, item.name);
    if (item.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(item.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('Spec 086 — SDK isolation, inertia, and token hygiene', () => {
  it('only frontend/src/features/room/media/livekitAdapter.ts imports livekit-client and only RoomProvider wires mediaClient', () => {
    const srcRoot = join(process.cwd(), 'src');
    const files = walkTsFiles(srcRoot);
    const sdkImporters: string[] = [];
    const mediaClientImporters: string[] = [];

    for (const file of files) {
      const rel = relative(srcRoot, file).replace(/\\/g, '/');
      const content = readFileSync(file, 'utf8');
      if (/from\s+['"]livekit-client['"]|import\s*\(\s*['"]livekit-client['"]\s*\)/.test(content)) {
        sdkImporters.push(rel);
      }
      if (
        rel !== 'features/room/media/mediaClient.ts' &&
        rel !== 'features/room/media/livekitAdapter.ts' &&
        /(mediaClient|livekitAdapter)/.test(content)
      ) {
        mediaClientImporters.push(rel);
      }
    }

    expect(sdkImporters).toEqual(['features/room/media/livekitAdapter.ts']);
    expect(mediaClientImporters).toEqual(['features/room/state/RoomProvider.tsx']);
  });

  it('never persists tokens to storage, exposes them in state, or logs them', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const localSetSpy = vi.spyOn(Storage.prototype, 'setItem');

    try {
      const h = createHarness();
      await h.joinAndAck(
        makeJoinData({
          token: 'super-secret-av-token-xyz',
          screen: {
            url: 'ws://127.0.0.1:7880',
            token: 'super-secret-screen-token-abc',
            expiresAt: '2026-12-30T22:00:00.000Z',
          },
        }),
      );

      const serializedState = JSON.stringify(h.client.getState());
      expect(serializedState).not.toContain('super-secret-av-token-xyz');
      expect(serializedState).not.toContain('super-secret-screen-token-abc');
      expect(localSetSpy).not.toHaveBeenCalled();

      const allLogs = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errorSpy.mock.calls]
        .flat()
        .map(String)
        .join(' ');
      expect(allLogs).not.toContain('super-secret-av-token-xyz');
      expect(allLogs).not.toContain('super-secret-screen-token-abc');

      h.client.dispose();
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
      localSetSpy.mockRestore();
    }
  });
});

describe('Spec 086 — Join video, remembered settings, Watch receive-only, and selective subscribe', () => {
  it('stays inert until Join video with current private ack, keeps both devices off despite remembered settings, and disables auto-subscribe', async () => {
    const getUserMedia = vi.fn();
    const h = createHarness({
      rememberedSettings: { micOn: true, cameraOn: true },
      mediaDevices: { getUserMedia },
    });

    expect(h.client.getState().status).toBe('idle');
    expect(h.connections).toHaveLength(0);
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(0);

    // Non-gesture join is refused
    const refused = await h.client.joinCall({ userGesture: false });
    expect(refused.ok).toBe(false);
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(0);

    const joinPromise = h.client.joinCall({ userGesture: true });
    expect(h.client.getState().status).toBe('joining');
    expect(h.connections).toHaveLength(0);

    const [joinCall] = h.fakeSocket.findCalls('media:join');
    joinCall.ack({ ok: true, data: makeJoinData() });
    const result = await joinPromise;

    expect(result.ok).toBe(true);
    expect(h.client.getState().status).toBe('connected');
    expect(h.client.getState().sources.microphone.status).toBe('off');
    expect(h.client.getState().sources.camera.status).toBe('off');
    expect(h.client.getState().sources.screen_share.status).toBe('off');
    expect(getUserMedia).not.toHaveBeenCalled();

    const av = h.latestConnection('av')!;
    const screen = h.latestConnection('screen')!;
    expect(av.connectCalls).toHaveLength(1);
    expect(av.connectCalls[0].options).toEqual({ autoSubscribe: false });
    expect(screen.connectCalls).toHaveLength(1);
    expect(screen.connectCalls[0].options).toEqual({ autoSubscribe: false });

    h.client.dispose();
  });

  it('keeps Watch strictly receive-only, never connects to screen room, and never infers screen access from AV identity', async () => {
    const getUserMedia = vi.fn();
    const getDisplayMedia = vi.fn();
    const h = createHarness({
      role: 'watch',
      mediaDevices: { getUserMedia },
      displayMedia: { getDisplayMedia },
    });

    await h.joinAndAck(makeJoinData());

    // Watch must never open a screen connection even if screen credentials were present
    expect(h.latestConnection('av')).toBeDefined();
    expect(h.latestConnection('screen')).toBeUndefined();

    // Watch cannot capture or publish any source
    expect((await h.client.enableMic({ userGesture: true })).ok).toBe(false);
    expect((await h.client.previewCamera({ userGesture: true })).ok).toBe(false);
    expect((await h.client.startScreenShare({ userGesture: true })).ok).toBe(false);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(h.fakeSocket.findCalls('media:source')).toHaveLength(0);

    // Even if media:state includes screen_share or a screen track appears on AV, Watch never subscribes to screen
    h.fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 1,
      userId: PEER_A_USER_ID,
      identity: 'av-peer-a',
      screenIdentity: 'scr-peer-a',
      sources: ['microphone', 'camera', 'screen_share'],
    } satisfies MediaState);

    h.client.setVisibleRemoteUsers([PEER_A_USER_ID]);
    const av = h.latestConnection('av')!;
    av.emit('trackPublished', {
      trackSid: 'sid-audio-a',
      participantIdentity: 'av-peer-a',
      kind: 'audio',
      source: 'microphone',
      isSubscribed: false,
    });
    av.emit('trackPublished', {
      trackSid: 'sid-cam-a',
      participantIdentity: 'av-peer-a',
      kind: 'video',
      source: 'camera',
      isSubscribed: false,
    });
    av.emit('trackPublished', {
      trackSid: 'sid-screen-on-av',
      participantIdentity: 'av-peer-a',
      kind: 'video',
      source: 'screen_share',
      isSubscribed: false,
    });

    expect(av.subscribedSids.has('sid-audio-a')).toBe(true);
    expect(av.subscribedSids.has('sid-cam-a')).toBe(true);
    expect(av.subscribedSids.has('sid-screen-on-av')).toBe(false);

    h.client.dispose();
  });

  it('connects when subscriptions are initially denied, waits for backend permission before subscribing, and resumes blocked audio by gesture', async () => {
    const h = createHarness({
      initialPermissions: {
        av: { canSubscribe: false, canPublish: false },
        screen: { canSubscribe: false, canPublish: false },
      },
    });

    await h.joinAndAck();
    const av = h.latestConnection('av')!;
    const screen = h.latestConnection('screen')!;

    expect(h.client.getState().status).toBe('connected');
    expect(h.client.getState().canSubscribeAv).toBe(false);

    h.fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 1,
      userId: PEER_A_USER_ID,
      identity: 'av-peer-a',
      screenIdentity: 'scr-peer-a',
      sources: ['microphone', 'camera', 'screen_share'],
    } satisfies MediaState);
    h.client.setVisibleRemoteUsers([PEER_A_USER_ID]);

    av.emit('trackPublished', {
      trackSid: 'sid-audio-a',
      participantIdentity: 'av-peer-a',
      kind: 'audio',
      source: 'microphone',
      isSubscribed: false,
    });
    av.emit('trackPublished', {
      trackSid: 'sid-cam-a',
      participantIdentity: 'av-peer-a',
      kind: 'video',
      source: 'camera',
      isSubscribed: false,
    });
    screen.emit('trackPublished', {
      trackSid: 'sid-scr-a',
      participantIdentity: 'scr-peer-a',
      kind: 'video',
      source: 'screen_share',
      isSubscribed: false,
    });

    // Denied initially: zero subscriptions
    expect(av.subscribedSids.size).toBe(0);
    expect(screen.subscribedSids.size).toBe(0);

    // Backend enables subscriptions on AV & screen
    av.emit('participantPermissionsChanged', { canSubscribe: true, canPublish: false });
    screen.emit('participantPermissionsChanged', { canSubscribe: true, canPublish: false });

    expect(av.subscribedSids.has('sid-audio-a')).toBe(true);
    expect(av.subscribedSids.has('sid-cam-a')).toBe(true);
    expect(screen.subscribedSids.has('sid-scr-a')).toBe(true);

    // Blocked audio resumed only on user gesture
    av.emit('audioPlaybackStatusChanged', false);
    expect(h.client.getState().audioPlaybackBlocked).toBe(true);
    expect(await h.client.resumeAudio({ userGesture: false })).toBe(false);
    expect(av.startAudioCalls).toBe(0);
    expect(await h.client.resumeAudio({ userGesture: true })).toBe(true);
    expect(av.startAudioCalls).toBe(1);
    expect(h.client.getState().audioPlaybackBlocked).toBe(false);

    h.client.dispose();
  });

  it('resolves mic/camera by AV identity and screen only by screenIdentity, clearing stale mappings on replacement, revoke, and epoch changes', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av = h.latestConnection('av')!;
    const screen = h.latestConnection('screen')!;

    h.client.setVisibleRemoteUsers([PEER_A_USER_ID]);

    // Unauthorized screen track using AV identity on screen room must be ignored
    h.fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 1,
      userId: PEER_A_USER_ID,
      identity: 'av-peer-a-v1',
      screenIdentity: 'scr-peer-a-v1',
      sources: ['microphone', 'camera', 'screen_share'],
    } satisfies MediaState);

    screen.emit('trackPublished', {
      trackSid: 'sid-wrong-id',
      participantIdentity: 'av-peer-a-v1',
      kind: 'video',
      source: 'screen_share',
      isSubscribed: false,
    });
    screen.emit('trackPublished', {
      trackSid: 'sid-scr-v1',
      participantIdentity: 'scr-peer-a-v1',
      kind: 'video',
      source: 'screen_share',
      isSubscribed: false,
    });
    av.emit('trackPublished', {
      trackSid: 'sid-cam-v1',
      participantIdentity: 'av-peer-a-v1',
      kind: 'video',
      source: 'camera',
      isSubscribed: false,
    });

    expect(screen.subscribedSids.has('sid-wrong-id')).toBe(false);
    expect(screen.subscribedSids.has('sid-scr-v1')).toBe(true);
    expect(av.subscribedSids.has('sid-cam-v1')).toBe(true);

    // Stale revision ignored
    h.fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 1,
      userId: PEER_A_USER_ID,
      identity: 'av-peer-a-v1',
      sources: [],
    } satisfies MediaState);
    expect(av.subscribedSids.has('sid-cam-v1')).toBe(true);

    // Replacement with new identity & cleared screenIdentity unsubscribes old tracks
    h.fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 2,
      userId: PEER_A_USER_ID,
      identity: 'av-peer-a-v2',
      sources: ['camera'],
    } satisfies MediaState);

    expect(av.subscribedSids.has('sid-cam-v1')).toBe(false);
    expect(screen.subscribedSids.has('sid-scr-v1')).toBe(false);

    h.client.dispose();
  });
});

describe('Spec 086 — Hidden tab video suppression (59 / 60 / 61 s, new publications, rapid changes, teardown)', () => {
  it('keeps audio and seat, unsubscribes all video including screen at >60 s, handles 59/60/61 s, new publications while hidden, rapid toggles, and return', async () => {
    const h = createHarness();
    await h.joinAndAck();
    const av = h.latestConnection('av')!;
    const screen = h.latestConnection('screen')!;

    h.client.setVisibleRemoteUsers([PEER_A_USER_ID, PEER_B_USER_ID]);
    h.fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 1,
      userId: PEER_A_USER_ID,
      identity: 'av-a',
      screenIdentity: 'scr-a',
      sources: ['microphone', 'camera', 'screen_share'],
    } satisfies MediaState);

    av.emit('trackPublished', {
      trackSid: 'sid-a-mic',
      participantIdentity: 'av-a',
      kind: 'audio',
      source: 'microphone',
      isSubscribed: false,
    });
    av.emit('trackPublished', {
      trackSid: 'sid-a-cam',
      participantIdentity: 'av-a',
      kind: 'video',
      source: 'camera',
      isSubscribed: false,
    });
    screen.emit('trackPublished', {
      trackSid: 'sid-a-scr',
      participantIdentity: 'scr-a',
      kind: 'video',
      source: 'screen_share',
      isSubscribed: false,
    });

    expect(av.subscribedSids.has('sid-a-mic')).toBe(true);
    expect(av.subscribedSids.has('sid-a-cam')).toBe(true);
    expect(screen.subscribedSids.has('sid-a-scr')).toBe(true);

    // Rapid visibility toggle resets timer
    h.visibility.setHidden(true);
    h.clock.advanceBy(50_000);
    h.visibility.setHidden(false);
    h.visibility.setHidden(true);

    // At 59 s: still subscribed
    h.clock.advanceBy(59_000);
    expect(av.subscribedSids.has('sid-a-cam')).toBe(true);
    expect(screen.subscribedSids.has('sid-a-scr')).toBe(true);

    // At 60 s exact: still subscribed
    h.clock.advanceBy(1_000);
    expect(av.subscribedSids.has('sid-a-cam')).toBe(true);
    expect(screen.subscribedSids.has('sid-a-scr')).toBe(true);

    // At 61 s (>60 s): all video including screen unsubscribed, audio & seat kept
    h.clock.advanceBy(1_000);
    expect(av.subscribedSids.has('sid-a-mic')).toBe(true);
    expect(av.subscribedSids.has('sid-a-cam')).toBe(false);
    expect(screen.subscribedSids.has('sid-a-scr')).toBe(false);
    expect(h.client.getState().seatIntact).toBe(true);

    // New publications while hidden (>60 s): audio subscribes, video stays unsubscribed
    h.fakeSocket.trigger('media:state', {
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      mediaEpoch: 1,
      revision: 1,
      userId: PEER_B_USER_ID,
      identity: 'av-b',
      sources: ['microphone', 'camera'],
    } satisfies MediaState);
    av.emit('trackPublished', {
      trackSid: 'sid-b-mic',
      participantIdentity: 'av-b',
      kind: 'audio',
      source: 'microphone',
      isSubscribed: false,
    });
    av.emit('trackPublished', {
      trackSid: 'sid-b-cam',
      participantIdentity: 'av-b',
      kind: 'video',
      source: 'camera',
      isSubscribed: false,
    });
    expect(av.subscribedSids.has('sid-b-mic')).toBe(true);
    expect(av.subscribedSids.has('sid-b-cam')).toBe(false);

    // Return to visible: restores all eligible visible video tracks including screen and new peer B
    h.visibility.setHidden(false);
    expect(av.subscribedSids.has('sid-a-cam')).toBe(true);
    expect(screen.subscribedSids.has('sid-a-scr')).toBe(true);
    expect(av.subscribedSids.has('sid-b-cam')).toBe(true);

    // Teardown cleans up visibility listener and timers
    h.visibility.setHidden(true);
    h.client.dispose();
    expect(h.visibility.listenerCount()).toBe(0);
    expect(h.clock.activeTimerCount()).toBe(0);
  });
});

describe('Spec 086 — Local capture, source authorization, display picker, SOURCE_FULL, expiry, and stale acks', () => {
  it('requests mic-only permission, publishes only after pending ack, renders active only on confirmation, and stops on expiry or disable', async () => {
    const micTrack = createFakeTrack('audio', 'mic-1');
    const getUserMedia = vi.fn(async () => createFakeStream([micTrack]));
    const h = createHarness({ mediaDevices: { getUserMedia } });

    await h.joinAndAck();
    const av = h.latestConnection('av')!;

    const enablePromise = h.client.enableMic({ userGesture: true });
    await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));

    // Mic-only constraint
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true, video: false });
    // Not published before ack
    expect(av.publishCalls).toHaveLength(0);

    const [srcCall] = h.fakeSocket.findCalls('media:source');
    expect(srcCall.payload).toMatchObject({
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      source: 'microphone',
      enabled: true,
    });

    // Pending ack -> publish, but NOT active yet
    srcCall.ack({ ok: true, data: { status: 'pending', revision: 1 } });
    const enableResult = await enablePromise;
    expect(enableResult.ok).toBe(true);
    expect(av.publishCalls).toHaveLength(1);
    expect(av.publishCalls[0].source).toBe('microphone');
    expect(h.client.getState().sources.microphone.status).toBe('pending');

    // Confirmation -> active
    h.fakeSocket.trigger('media:source-status', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      source: 'microphone',
      status: 'active',
      revision: 2,
    });
    expect(h.client.getState().sources.microphone.status).toBe('active');

    // Source-status expiry / stopped -> stops capture & unpublishes immediately
    h.fakeSocket.trigger('media:source-status', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      source: 'microphone',
      status: 'stopped',
      revision: 3,
    });
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(av.unpublishCalls).toContain('microphone');
    expect(h.client.getState().sources.microphone.status).toBe('off');

    h.client.dispose();
  });

  it('supports local-only camera preview then Share camera, cancel, busy/denied errors, SOURCE_FULL, and late permission after leave', async () => {
    const camTrack1 = createFakeTrack('video', 'cam-1');
    const camTrack2 = createFakeTrack('video', 'cam-2');
    let resolveLateCam!: (stream: LocalMediaStreamLike) => void;
    let callCount = 0;

    const getUserMedia = vi.fn(() => {
      callCount += 1;
      if (callCount === 1) return Promise.reject(makeDomError('NotAllowedError'));
      if (callCount === 2) return Promise.reject(makeDomError('NotReadableError'));
      if (callCount === 3) return Promise.resolve(createFakeStream([camTrack1]));
      if (callCount === 4) return Promise.resolve(createFakeStream([camTrack2]));
      return new Promise<LocalMediaStreamLike>((resolve) => {
        resolveLateCam = resolve;
      });
    });

    const h = createHarness({ mediaDevices: { getUserMedia } });
    await h.joinAndAck();
    const av = h.latestConnection('av')!;

    // Denied
    const denied = await h.client.previewCamera({ userGesture: true });
    expect(denied.ok).toBe(false);
    expect(h.client.getState().sources.camera.errorCode).toBe('denied');

    // Busy
    const busy = await h.client.previewCamera({ userGesture: true });
    expect(busy.ok).toBe(false);
    expect(h.client.getState().sources.camera.errorCode).toBe('busy');

    // Local-only preview (no media:source, no publish) then cancel
    const prev1 = await h.client.previewCamera({ userGesture: true });
    expect(prev1.ok).toBe(true);
    expect(h.client.getState().sources.camera.status).toBe('previewing');
    expect(h.fakeSocket.findCalls('media:source')).toHaveLength(0);
    expect(av.publishCalls).toHaveLength(0);

    h.client.cancelCameraPreview();
    expect(camTrack1.stop).toHaveBeenCalledTimes(1);
    expect(h.client.getState().sources.camera.status).toBe('off');

    // Preview then Share camera -> SOURCE_FULL stops capture and stays listening
    await h.client.previewCamera({ userGesture: true });
    const sharePromise = h.client.shareCamera({ userGesture: true });
    await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));
    h.fakeSocket.findCalls('media:source')[0].ack({
      ok: false,
      code: 'SOURCE_FULL',
      message: 'No camera slots available.',
    });
    const shareResult = await sharePromise;
    expect(shareResult.ok).toBe(false);
    expect(shareResult.errorCode).toBe('SOURCE_FULL');
    expect(camTrack2.stop).toHaveBeenCalledTimes(1);
    expect(av.publishCalls).toHaveLength(0);
    expect(h.client.getState().status).toBe('connected');
    expect(h.client.getState().sources.camera.errorCode).toBe('SOURCE_FULL');

    // Late permission success after leave stops resolved track immediately
    const latePromise = h.client.previewCamera({ userGesture: true });
    await h.client.leaveCall();
    const lateTrack = createFakeTrack('video', 'cam-late');
    resolveLateCam(createFakeStream([lateTrack]));
    const lateResult = await latePromise;
    expect(lateResult.ok).toBe(false);
    expect(lateTrack.stop).toHaveBeenCalledTimes(1);

    h.client.dispose();
  });

  it('invokes display picker directly on gesture without system audio, handles Stop sharing from browser, and cancels pending sources ignoring stale acks', async () => {
    const screenTrack = createFakeTrack('video', 'scr-1');
    const strayAudio = createFakeTrack('audio', 'scr-audio');
    const getDisplayMedia = vi.fn(async () => createFakeStream([screenTrack, strayAudio]));

    const h = createHarness({ displayMedia: { getDisplayMedia } });
    await h.joinAndAck();
    const screenConn = h.latestConnection('screen')!;

    // Invoke synchronously on gesture BEFORE any socket media:source call
    const startPromise = h.client.startScreenShare({ userGesture: true });
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: false });
    expect(h.fakeSocket.findCalls('media:source')).toHaveLength(0);

    await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));
    // Any accidental system audio track is stopped immediately
    expect(strayAudio.stop).toHaveBeenCalledTimes(1);

    // Cancel pending source BEFORE ack arrives -> stops capture immediately, ignores stale ack
    const pendingCall = h.fakeSocket.findCalls('media:source')[0];
    await h.client.cancelPendingSource('screen_share');
    expect(screenTrack.stop).toHaveBeenCalledTimes(1);
    expect(h.client.getState().sources.screen_share.status).toBe('off');

    // Stale ack arrives after cancel -> must NOT publish!
    pendingCall.ack({ ok: true, data: { status: 'pending', revision: 1 } });
    await startPromise;
    expect(screenConn.publishCalls).toHaveLength(0);

    // Second screen share succeeds, then user clicks "Stop sharing" in browser UI
    const screenTrack2 = createFakeTrack('video', 'scr-2');
    getDisplayMedia.mockResolvedValueOnce(createFakeStream([screenTrack2]));
    const start2 = h.client.startScreenShare({ userGesture: true });
    await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source').length).toBeGreaterThanOrEqual(2));
    const enableCalls = h.fakeSocket
      .findCalls('media:source')
      .filter((c) => c.payload.source === 'screen_share' && c.payload.enabled === true);
    enableCalls[enableCalls.length - 1].ack({ ok: true, data: { status: 'pending', revision: 2 } });
    await start2;
    expect(screenConn.publishCalls).toHaveLength(1);

    h.fakeSocket.trigger('media:source-status', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      source: 'screen_share',
      status: 'active',
      revision: 3,
    });
    expect(h.client.getState().sources.screen_share.status).toBe('active');

    // Browser "Stop sharing" emits ended on track
    screenTrack2.emitEnded();
    expect(screenConn.unpublishCalls).toContain('screen_share');
    expect(h.client.getState().sources.screen_share.status).toBe('off');
    const disableCalls = h.fakeSocket
      .findCalls('media:source')
      .filter((c) => c.payload.source === 'screen_share' && c.payload.enabled === false);
    expect(disableCalls.length).toBeGreaterThanOrEqual(1);

    h.client.dispose();
  });
});

describe('Spec 086 — Rotation (media:rejoin), reconnect, 30 s retry cap, revocation, and service failure', () => {
  it('handles private media:rejoin only for active call with fresh grant and devices off, ignoring stale epochs and leave racing rotation', async () => {
    const micTrack = createFakeTrack('audio', 'mic-rot');
    const getUserMedia = vi.fn(async () => createFakeStream([micTrack]));
    const h = createHarness({ mediaDevices: { getUserMedia } });

    // Rejoin before joining call is ignored
    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(0);

    await h.joinAndAck();
    const oldAv = h.latestConnection('av')!;
    const oldScreen = h.latestConnection('screen')!;

    // Enable mic first
    const micPromise = h.client.enableMic({ userGesture: true });
    await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));
    h.fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
    await micPromise;

    // Stale epoch / wrong grant ignored
    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 99,
      nextMediaEpoch: 100,
    });
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(1);

    // Valid rotation
    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      nextMediaEpoch: 2,
    });

    // Old capture stopped, old connections disconnected, fresh media:join issued
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(oldAv.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(oldScreen.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(2);

    const [firstJoin, secondJoin] = h.fakeSocket.findCalls('media:join');
    expect(secondJoin.payload.requestId).not.toBe(firstJoin.payload.requestId);

    secondJoin.ack({
      ok: true,
      data: makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }),
    });
    await vi.waitFor(() => expect(h.client.getState().mediaEpoch).toBe(2));
    expect(h.client.getState().grantId).toBe(GRANT_2);
    expect(h.client.getState().sources.microphone.status).toBe('off');
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    // Leave racing an in-flight rotation drops the late join ack
    h.fakeSocket.trigger('media:rejoin', {
      roomId: ROOM_ID,
      grantId: GRANT_2,
      mediaEpoch: 2,
      nextMediaEpoch: 3,
    });
    expect(h.fakeSocket.findCalls('media:join')).toHaveLength(3);
    const connCountBeforeLeave = h.connections.length;

    await h.client.leaveCall();
    h.fakeSocket.findCalls('media:join')[2].ack({
      ok: true,
      data: makeJoinData({ grantId: '88888888-8888-4888-8888-888888888888', mediaEpoch: 3 }),
    });
    await Promise.resolve();
    expect(h.connections.length).toBe(connCountBeforeLeave);
    expect(h.client.getState().status).toBe('idle');

    h.client.dispose();
  });

  it('stops and unpublishes on reconnect without auto-recapture, caps all retries at 30 s, and stops immediately on removal or socket loss', async () => {
    // Bounded SDK reconnect policy unit check
    let allowed = true;
    const policy = createBoundedReconnectPolicy({
      maxRetryDurationMs: 30_000,
      shouldRetry: () => allowed,
    });
    expect(policy.nextRetryDelayInMs({ retryCount: 0, elapsedMs: 0 })).toBeGreaterThan(0);
    expect(policy.nextRetryDelayInMs({ retryCount: 3, elapsedMs: 29_999 })).toBeGreaterThan(0);
    expect(policy.nextRetryDelayInMs({ retryCount: 4, elapsedMs: 30_000 })).toBeNull();
    allowed = false;
    expect(policy.nextRetryDelayInMs({ retryCount: 0, elapsedMs: 0 })).toBeNull();

    const micTrack = createFakeTrack('audio', 'mic-rec');
    const getUserMedia = vi.fn(async () => createFakeStream([micTrack]));
    const h = createHarness({ mediaDevices: { getUserMedia } });

    await h.joinAndAck();
    const av = h.latestConnection('av')!;

    // Enable mic
    const micPromise = h.client.enableMic({ userGesture: true });
    await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));
    h.fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
    await micPromise;

    // Reconnecting stops capture & unpublishes, never auto-recaptures even if reconnected fires
    av.emit('reconnecting');
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(av.unpublishAllCalls).toBeGreaterThanOrEqual(1);
    expect(h.client.getState().status).toBe('reconnecting');
    expect(h.client.getState().sources.microphone.status).toBe('off');

    av.emit('reconnected');
    expect(h.client.getState().status).toBe('connected');
    expect(h.client.getState().sources.microphone.status).toBe('off');
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    // Reconnect exceeds 30 s -> stops all retries, requires explicit user retry
    av.emit('reconnecting');
    h.clock.advanceBy(30_000);
    expect(av.stopRetriesCalls).toBeGreaterThanOrEqual(1);
    expect(h.client.getState().status).toBe('timed_out');
    expect(h.client.getState().errorCode).toBe('RETRY_TIMEOUT');
    expect(h.client.getState().seatIntact).toBe(true);
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    // Explicit user retry gets fresh call, then member:removed stops retries immediately
    await h.joinAndAck(makeJoinData({ grantId: GRANT_2, mediaEpoch: 2 }));
    const av2 = h.latestConnection('av')!;
    const screen2 = h.latestConnection('screen')!;
    av2.emit('reconnecting');
    expect(av2.shouldRetry()).toBe(true);

    h.fakeSocket.trigger('member:removed', {
      roomId: ROOM_ID,
      userId: SELF_USER_ID,
      reason: 'kicked',
    });
    expect(av2.shouldRetry()).toBe(false);
    expect(av2.stopRetriesCalls).toBeGreaterThanOrEqual(1);
    expect(screen2.stopRetriesCalls).toBeGreaterThanOrEqual(1);
    expect(h.client.getState().seatIntact).toBe(false);

    // Socket disconnect also stops retries immediately on a separate client
    const h2 = createHarness();
    await h2.joinAndAck();
    const av3 = h2.latestConnection('av')!;
    av3.emit('reconnecting');
    expect(av3.shouldRetry()).toBe(true);
    h2.fakeSocket.trigger('disconnect');
    expect(av3.shouldRetry()).toBe(false);
    expect(av3.stopRetriesCalls).toBeGreaterThanOrEqual(1);
    expect(h2.client.getState().status).toBe('failed');
    h2.client.dispose();

    h.client.dispose();
  });

  it('handles service failure without room leave, handles media:revoked, and disposes tracks, listeners, timers, and both connections', async () => {
    const h = createHarness();

    // Service failure on media:join keeps seatIntact
    const failPromise = h.client.joinCall({ userGesture: true });
    h.fakeSocket.findCalls('media:join')[0].ack({
      ok: false,
      code: 'MEDIA_UNAVAILABLE',
      message: 'Media service unavailable.',
    });
    const failRes = await failPromise;
    expect(failRes.ok).toBe(false);
    expect(h.client.getState().status).toBe('failed');
    expect(h.client.getState().errorCode).toBe('MEDIA_UNAVAILABLE');
    expect(h.client.getState().seatIntact).toBe(true);

    // Subsequent valid join succeeds, then media:revoked stops everything without room leave
    await h.joinAndAck();
    const av = h.latestConnection('av')!;
    const screen = h.latestConnection('screen')!;

    h.fakeSocket.trigger('media:revoked', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      pending: true,
    });
    expect(h.client.getState().status).toBe('revoked');
    expect(h.client.getState().revocationPending).toBe(true);
    expect(h.client.getState().seatIntact).toBe(true);
    expect(av.disconnectCalls).toBeGreaterThanOrEqual(1);
    expect(screen.disconnectCalls).toBeGreaterThanOrEqual(1);

    h.fakeSocket.trigger('media:revoked', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      pending: false,
    });
    expect(h.client.getState().revocationPending).toBe(false);

    // Dispose cleans up both connections, socket listeners, visibility listeners, and timers
    h.client.dispose();
    expect(av.disposed).toBe(true);
    expect(screen.disposed).toBe(true);
    expect(h.fakeSocket.listenerCount()).toBe(0);
    expect(h.visibility.listenerCount()).toBe(0);
    expect(h.clock.activeTimerCount()).toBe(0);
  });
});
