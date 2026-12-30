import { describe, expect, it, vi } from 'vitest';
import type { AckResult, MediaJoin } from '@nexus/contracts';
import type {
  LocalMediaStreamLike,
  LocalMediaTrackLike,
  MediaDevicesLike,
} from '../../src/features/room/media/localDevices';
import type {
  VisibilitySourceLike,
  VisibilityTimersLike,
} from '../../src/features/room/media/videoVisibility';
import type {
  LiveKitConnectionKind,
  LiveKitTrackSource,
  MediaLocalPermissions,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import {
  createRoomMediaClient,
  type DisplayMediaDevicesLike,
  type MediaSocketLike,
} from '../../src/features/room/media/mediaClient';

const ROOM_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const SELF_USER_ID = '33333333-3333-4333-8333-333333333333';
const GRANT_1 = '66666666-6666-4666-8666-666666666666';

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
  const nowMs = startMs;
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
  return { now: () => nowMs, timers };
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

function createFakeSocket() {
  const handlers = new Map<string, Set<(...args: unknown[]) => void>>();
  const emitted: EmittedCall[] = [];
  const socket: MediaSocketLike = {
    connected: true,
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
    for (const listener of [...(handlers.get(event) ?? [])]) {
      listener(...args);
    }
  }
  return {
    socket,
    emitted,
    trigger,
    findCalls: (event: string) => emitted.filter((c) => c.event === event),
  };
}

class FakeConn implements MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  canPlaybackAudio = true;
  permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: false };
  publishedBySource = new Map<LiveKitTrackSource, LocalMediaTrackLike>();

  private listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  constructor(kind: LiveKitConnectionKind) {
    this.kind = kind;
  }

  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {
    this.publishedBySource.clear();
  }
  async publishTrack(track: LocalMediaTrackLike, source: LiveKitTrackSource): Promise<void> {
    this.publishedBySource.set(source, track);
  }
  async unpublishTrack(source: LiveKitTrackSource, track?: LocalMediaTrackLike): Promise<void> {
    const current = this.publishedBySource.get(source);
    if (!track || current === track) {
      this.publishedBySource.delete(source);
    }
  }
  async unpublishAllLocalTracks(): Promise<void> {
    this.publishedBySource.clear();
  }
  setSubscribed(): void {}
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
}

function makeJoinData(): MediaJoin {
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
  };
}

function createHarness(opts: {
  mediaDevices?: MediaDevicesLike;
  displayMedia?: DisplayMediaDevicesLike;
}) {
  const clock = createClock();
  const fakeSocket = createFakeSocket();
  const conns: FakeConn[] = [];
  let reqSeq = 0;

  const client = createRoomMediaClient({
    roomId: ROOM_ID,
    sessionId: SESSION_ID,
    userId: SELF_USER_ID,
    role: 'seated',
    socket: fakeSocket.socket,
    createConnection: (kind) => {
      const c = new FakeConn(kind);
      conns.push(c);
      return c;
    },
    mediaDevices: opts.mediaDevices,
    displayMedia: opts.displayMedia,
    visibilitySource: createFakeVisibility(),
    now: clock.now,
    timers: clock.timers,
    createRequestId: () => `33333333-4444-4555-8666-${String(++reqSeq).padStart(12, '0')}`,
  });

  async function joinAndAck() {
    const p = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join').at(-1)!.ack({ ok: true, data: makeJoinData() });
    return p;
  }

  return {
    client,
    fakeSocket,
    joinAndAck,
    conn: (kind: LiveKitConnectionKind) => conns.find((c) => c.kind === kind)!,
  };
}

describe('Spec 086 Round 3 — Duplicate shareCamera and startScreenShare guards', () => {
  it('blocks duplicate shareCamera during pending and active without clobbering state, preserves track and stop, and allows legitimate restart', async () => {
    const cam1 = createFakeTrack('video', 'cam-1');
    const cam2 = createFakeTrack('video', 'cam-2');
    let camIdx = 0;
    const getUserMedia = vi.fn(async () => createFakeStream([++camIdx === 1 ? cam1 : cam2]));
    const h = createHarness({ mediaDevices: { getUserMedia } });

    await h.joinAndAck();
    const av = h.conn('av');

    await h.client.previewCamera({ userGesture: true });
    const shareP1 = h.client.shareCamera({ userGesture: true });
    await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));

    // Duplicate shareCamera while pending (before media:source ack)
    const dupWhilePending = await h.client.shareCamera({ userGesture: true });
    expect(dupWhilePending.ok).toBe(false);
    expect(h.client.getState().sources.camera.status).toBe('pending');
    expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1);
    expect(cam1.readyState).toBe('live');

    // Original pending ack completes -> published, then confirmed active
    h.fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
    expect((await shareP1).ok).toBe(true);
    h.fakeSocket.trigger('media:source-status', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      source: 'camera',
      status: 'active',
      revision: 2,
    });
    expect(h.client.getState().sources.camera.status).toBe('active');
    expect(av.publishedBySource.get('camera')).toBe(cam1);

    // Duplicate shareCamera while active -> refused without changing active state or stopping live track
    const dupWhileActive = await h.client.shareCamera({ userGesture: true });
    expect(dupWhileActive.ok).toBe(false);
    expect(h.client.getState().sources.camera.status).toBe('active');
    expect(h.client.getState().sources.camera.errorCode).toBeNull();
    expect(cam1.readyState).toBe('live');
    expect(av.publishedBySource.get('camera')).toBe(cam1);

    // Original can still be stopped cleanly
    await h.client.cancelPendingSource('camera');
    expect(cam1.readyState).toBe('ended');
    expect(av.publishedBySource.has('camera')).toBe(false);
    expect(h.client.getState().sources.camera.status).toBe('off');

    // Legitimate restart after stop succeeds
    expect((await h.client.previewCamera({ userGesture: true })).ok).toBe(true);
    const shareP2 = h.client.shareCamera({ userGesture: true });
    await vi.waitFor(() =>
      expect(
        h.fakeSocket
          .findCalls('media:source')
          .filter((c) => c.payload.source === 'camera' && c.payload.enabled === true),
      ).toHaveLength(2),
    );
    h.fakeSocket
      .findCalls('media:source')
      .filter((c) => c.payload.source === 'camera' && c.payload.enabled === true)[1]
      .ack({ ok: true, data: { status: 'pending', revision: 3 } });
    expect((await shareP2).ok).toBe(true);
    expect(av.publishedBySource.get('camera')).toBe(cam2);

    h.client.dispose();
  });

  it('blocks shareCamera while previewCamera permission is still in flight without clobbering requesting state', async () => {
    let resolvePreview!: (stream: LocalMediaStreamLike) => void;
    const camTrack = createFakeTrack('video', 'cam-inflight');
    const getUserMedia = vi.fn(
      () =>
        new Promise<LocalMediaStreamLike>((resolve) => {
          resolvePreview = resolve;
        }),
    );
    const h = createHarness({ mediaDevices: { getUserMedia } });
    await h.joinAndAck();

    const previewP = h.client.previewCamera({ userGesture: true });
    await vi.waitFor(() => expect(resolvePreview).toBeDefined());
    expect(h.client.getState().sources.camera.status).toBe('requesting');

    const earlyShare = await h.client.shareCamera({ userGesture: true });
    expect(earlyShare.ok).toBe(false);
    expect(h.client.getState().sources.camera.status).toBe('requesting');

    resolvePreview(createFakeStream([camTrack]));
    expect((await previewP).ok).toBe(true);
    expect(h.client.getState().sources.camera.status).toBe('previewing');

    h.client.dispose();
  });

  it('blocks duplicate startScreenShare during requesting, pending, and active without invoking second picker, preserves original track/stop, and allows restart', async () => {
    let resolveFirstPicker!: (stream: LocalMediaStreamLike) => void;
    const scr1 = createFakeTrack('video', 'scr-1');
    const scr2 = createFakeTrack('video', 'scr-2');
    let pickerCall = 0;

    const getDisplayMedia = vi.fn(() => {
      pickerCall += 1;
      if (pickerCall === 1) {
        return new Promise<LocalMediaStreamLike>((resolve) => {
          resolveFirstPicker = resolve;
        });
      }
      if (pickerCall === 2) {
        return Promise.resolve(createFakeStream([scr2]));
      }
      return Promise.reject(new Error('picker cancelled'));
    });

    const h = createHarness({ displayMedia: { getDisplayMedia } });
    await h.joinAndAck();
    const screenConn = h.conn('screen');

    // First startScreenShare invokes picker synchronously on gesture
    const startP1 = h.client.startScreenShare({ userGesture: true });
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(h.client.getState().sources.screen_share.status).toBe('requesting');

    // Duplicate while requesting -> blocked before second picker
    const dupWhileRequesting = await h.client.startScreenShare({ userGesture: true });
    expect(dupWhileRequesting.ok).toBe(false);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(h.client.getState().sources.screen_share.status).toBe('requesting');

    // Picker resolves -> pending media:source ack
    resolveFirstPicker(createFakeStream([scr1]));
    await vi.waitFor(() => expect(h.fakeSocket.findCalls('media:source')).toHaveLength(1));

    // Duplicate while pending -> blocked before second picker and does not invalidate pending ack
    const dupWhilePending = await h.client.startScreenShare({ userGesture: true });
    expect(dupWhilePending.ok).toBe(false);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(h.client.getState().sources.screen_share.status).toBe('pending');

    // Pending ack succeeds and becomes active
    h.fakeSocket.findCalls('media:source')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });
    expect((await startP1).ok).toBe(true);
    h.fakeSocket.trigger('media:source-status', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      source: 'screen_share',
      status: 'active',
      revision: 2,
    });
    expect(h.client.getState().sources.screen_share.status).toBe('active');
    expect(screenConn.publishedBySource.get('screen_share')).toBe(scr1);

    // Duplicate while active -> blocked before second picker, state stays active, original track stays live
    const dupWhileActive = await h.client.startScreenShare({ userGesture: true });
    expect(dupWhileActive.ok).toBe(false);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(h.client.getState().sources.screen_share.status).toBe('active');
    expect(h.client.getState().sources.screen_share.errorCode).toBeNull();
    expect(scr1.readyState).toBe('live');
    expect(screenConn.publishedBySource.get('screen_share')).toBe(scr1);

    // Original can still be stopped via browser Stop sharing
    scr1.emitEnded();
    expect(screenConn.publishedBySource.has('screen_share')).toBe(false);
    expect(h.client.getState().sources.screen_share.status).toBe('off');

    // Legitimate restart after stop invokes picker synchronously and succeeds
    const startP2 = h.client.startScreenShare({ userGesture: true });
    expect(getDisplayMedia).toHaveBeenCalledTimes(2);
    await vi.waitFor(() =>
      expect(
        h.fakeSocket
          .findCalls('media:source')
          .filter((c) => c.payload.source === 'screen_share' && c.payload.enabled === true),
      ).toHaveLength(2),
    );
    h.fakeSocket
      .findCalls('media:source')
      .filter((c) => c.payload.source === 'screen_share' && c.payload.enabled === true)[1]
      .ack({ ok: true, data: { status: 'pending', revision: 3 } });
    expect((await startP2).ok).toBe(true);
    expect(screenConn.publishedBySource.get('screen_share')).toBe(scr2);

    h.client.dispose();
  });
});
