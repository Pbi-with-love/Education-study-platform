import { describe, expect, it, vi } from 'vitest';
import {
  createLocalDeviceController,
  type LocalMediaStreamLike,
  type LocalMediaTrackLike,
  type MediaDevicesLike,
} from '../../src/features/room/media/localDevices';
import {
  createVideoVisibilityPolicy,
  type RemotePublicationSource,
  type VisibilityTimersLike,
} from '../../src/features/room/media/videoVisibility';

interface FakeTrack extends LocalMediaTrackLike {
  readonly id: string;
  readonly kind: 'audio' | 'video';
  readyState: 'live' | 'ended';
  readonly stop: ReturnType<typeof vi.fn<() => void>>;
  readonly addEventListener: ReturnType<typeof vi.fn<(type: 'ended', listener: () => void) => void>>;
  readonly removeEventListener: ReturnType<
    typeof vi.fn<(type: 'ended', listener: () => void) => void>
  >;
  emitEnded: () => void;
  listenerCount: () => number;
}

function createFakeTrack(
  kind: 'audio' | 'video',
  id: string,
  initialState: 'live' | 'ended' = 'live',
): FakeTrack {
  const listeners = new Set<() => void>();
  const track: FakeTrack = {
    id,
    kind,
    readyState: initialState,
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

interface DeferredRequest {
  constraints: { audio: boolean; video: boolean };
  resolve: (stream: LocalMediaStreamLike) => void;
  reject: (error: unknown) => void;
}

function createControlledMediaDevices() {
  const pending: DeferredRequest[] = [];
  const getUserMedia = vi.fn((constraints: { audio: boolean; video: boolean }) => {
    return new Promise<LocalMediaStreamLike>((resolve, reject) => {
      pending.push({ constraints: { ...constraints }, resolve, reject });
    });
  });
  const mediaDevices: MediaDevicesLike = { getUserMedia };
  return { mediaDevices, getUserMedia, pending };
}

function createDelayedClockAndTimers(startMs = 1_000) {
  let currentMs = startMs;
  let nextId = 1;
  const active = new Map<number, { dueMs: number; callback: () => void }>();
  const scheduledCallbacks: Array<() => void> = [];

  const timers: VisibilityTimersLike = {
    setTimeout: vi.fn((callback: () => void, delayMs: number) => {
      const id = nextId++;
      active.set(id, { dueMs: currentMs + delayMs, callback });
      scheduledCallbacks.push(callback);
      return id;
    }),
    clearTimeout: vi.fn((handle: unknown) => {
      if (typeof handle === 'number') {
        active.delete(handle);
      }
    }),
  };

  function advanceClockOnly(ms: number) {
    currentMs += ms;
  }

  function flushDueTimers() {
    while (true) {
      let nextEntry: [number, { dueMs: number; callback: () => void }] | null = null;
      for (const entry of active.entries()) {
        if (entry[1].dueMs <= currentMs) {
          if (!nextEntry || entry[1].dueMs < nextEntry[1].dueMs) {
            nextEntry = entry;
          }
        }
      }
      if (!nextEntry) break;
      const [id, item] = nextEntry;
      active.delete(id);
      item.callback();
    }
  }

  return {
    now: () => currentMs,
    timers,
    advanceClockOnly,
    flushDueTimers,
    pendingTimerCount: () => active.size,
    invokeLastScheduledCallback: () => {
      const cb = scheduledCallbacks[scheduledCallbacks.length - 1];
      cb?.();
    },
  };
}

describe('Spec 086A review: localDevices notification reentrancy', () => {
  it('blocks getUserMedia when a synchronous subscriber switches to Watch, revokes authority, or supersedes the operation during notify', async () => {
    const fake = createControlledMediaDevices();
    const controller = createLocalDeviceController({ mediaDevices: fake.mediaDevices });
    controller.enter({ role: 'seated', inCall: true });

    // 1. Synchronous subscriber switches to Watch during mic requesting notify -> getUserMedia must never run
    const unsubWatchMic = controller.subscribe((state) => {
      if (state.mic.status === 'requesting') {
        controller.enter({ role: 'watch', inCall: true });
      }
    });
    const watchMicPromise = controller.requestMic({ userGesture: true });
    unsubWatchMic();

    expect(fake.getUserMedia).not.toHaveBeenCalled();
    await expect(watchMicPromise).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(controller.getState().role).toBe('watch');
    expect(controller.getState().canCapture).toBe(false);
    expect(controller.getState().mic).toEqual({ status: 'off', track: null, error: null });

    // 2. Synchronous subscriber switches to Watch during camera requesting notify -> getUserMedia must never run
    controller.enter({ role: 'seated', inCall: true });
    const unsubWatchCam = controller.subscribe((state) => {
      if (state.camera.status === 'requesting') {
        controller.enter({ role: 'watch', inCall: true });
      }
    });
    const watchCamPromise = controller.requestCameraPreview({ userGesture: true });
    unsubWatchCam();

    expect(fake.getUserMedia).not.toHaveBeenCalled();
    await expect(watchCamPromise).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(controller.getState().role).toBe('watch');
    expect(controller.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: null,
    });

    // 3. Synchronous subscriber cancels and starts a newer mic request during requesting notify -> superseded op never calls getUserMedia
    controller.enter({ role: 'seated', inCall: true });
    let replaced = false;
    let replacementPromise: Promise<unknown> | null = null;
    const unsubSupersede = controller.subscribe((state) => {
      if (!replaced && state.mic.status === 'requesting') {
        replaced = true;
        controller.stopSource('mic');
        replacementPromise = controller.requestMic({ userGesture: true });
      }
    });

    const firstMicPromise = controller.requestMic({ userGesture: true });
    unsubSupersede();

    expect(fake.getUserMedia).toHaveBeenCalledTimes(1);
    await expect(firstMicPromise).resolves.toEqual({ ok: false, reason: 'cancelled' });

    const freshMic = createFakeTrack('audio', 'mic-superseding');
    fake.pending[0].resolve(createFakeStream([freshMic]));
    await expect(replacementPromise).resolves.toEqual({ ok: true, track: freshMic });
    expect(controller.getState().mic).toEqual({ status: 'ready', track: freshMic, error: null });

    controller.dispose();
  });

  it('prevents ended or revoked tracks from reaching onCameraShare or reporting success after synchronous notifications', async () => {
    const fake = createControlledMediaDevices();
    const onCameraShare = vi.fn<(track: LocalMediaTrackLike) => void>();
    const controller = createLocalDeviceController({
      mediaDevices: fake.mediaDevices,
      onCameraShare,
    });
    controller.enter({ role: 'seated', inCall: true });

    // 1. Leaving during shareCamera notify stops track, skips onCameraShare, and reports failure
    const camTrack1 = createFakeTrack('video', 'cam-leave-on-share');
    const preview1 = controller.requestCameraPreview({ userGesture: true });
    fake.pending[0].resolve(createFakeStream([camTrack1]));
    await preview1;

    const unsubLeave = controller.subscribe((state) => {
      if (state.camera.status === 'shared') {
        controller.leave();
      }
    });
    const shareAfterLeave = controller.shareCamera({ userGesture: true });
    unsubLeave();

    expect(camTrack1.stop).toHaveBeenCalledTimes(1);
    expect(camTrack1.readyState).toBe('ended');
    expect(onCameraShare).not.toHaveBeenCalled();
    expect(shareAfterLeave).toEqual({ ok: false, reason: 'cancelled' });
    expect(controller.getState().role).toBe('none');
    expect(controller.getState().canCapture).toBe(false);
    expect(controller.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: null,
    });

    // 2. Switching to Watch during shareCamera notify stops track, skips onCameraShare, and reports failure
    controller.enter({ role: 'seated', inCall: true });
    const camTrack2 = createFakeTrack('video', 'cam-watch-on-share');
    const preview2 = controller.requestCameraPreview({ userGesture: true });
    fake.pending[1].resolve(createFakeStream([camTrack2]));
    await preview2;

    const unsubWatch = controller.subscribe((state) => {
      if (state.camera.status === 'shared') {
        controller.enter({ role: 'watch', inCall: true });
      }
    });
    const shareAfterWatch = controller.shareCamera({ userGesture: true });
    unsubWatch();

    expect(camTrack2.stop).toHaveBeenCalledTimes(1);
    expect(onCameraShare).not.toHaveBeenCalled();
    expect(shareAfterWatch).toEqual({ ok: false, reason: 'cancelled' });
    expect(controller.getState().role).toBe('watch');

    // 3. Track ending via 'ended' event during shareCamera notify skips onCameraShare and reports ended
    controller.enter({ role: 'seated', inCall: true });
    const camTrack3 = createFakeTrack('video', 'cam-ended-event-on-share');
    const preview3 = controller.requestCameraPreview({ userGesture: true });
    fake.pending[2].resolve(createFakeStream([camTrack3]));
    await preview3;

    const unsubEndedEvent = controller.subscribe((state) => {
      if (state.camera.status === 'shared') {
        camTrack3.emitEnded();
      }
    });
    const shareAfterEndedEvent = controller.shareCamera({ userGesture: true });
    unsubEndedEvent();

    expect(onCameraShare).not.toHaveBeenCalled();
    expect(shareAfterEndedEvent).toEqual({ ok: false, reason: 'ended' });
    expect(controller.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: null,
    });

    // 4. Track stopped directly without 'ended' event during shareCamera notify skips onCameraShare, cleans up, and reports ended
    const camTrack4 = createFakeTrack('video', 'cam-silent-stop-on-share');
    const preview4 = controller.requestCameraPreview({ userGesture: true });
    fake.pending[3].resolve(createFakeStream([camTrack4]));
    await preview4;

    const unsubSilentStop = controller.subscribe((state) => {
      if (state.camera.status === 'shared') {
        camTrack4.stop();
      }
    });
    const shareAfterSilentStop = controller.shareCamera({ userGesture: true });
    unsubSilentStop();

    expect(onCameraShare).not.toHaveBeenCalled();
    expect(shareAfterSilentStop).toEqual({ ok: false, reason: 'ended' });
    expect(camTrack4.listenerCount()).toBe(0);
    expect(controller.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: null,
    });

    // 5. Already-ended preview track cannot enter shared state or reach onCameraShare
    const camTrack5 = createFakeTrack('video', 'cam-ended-before-share');
    const preview5 = controller.requestCameraPreview({ userGesture: true });
    fake.pending[4].resolve(createFakeStream([camTrack5]));
    await preview5;
    camTrack5.stop();

    const shareEndedPreview = controller.shareCamera({ userGesture: true });
    expect(onCameraShare).not.toHaveBeenCalled();
    expect(shareEndedPreview).toEqual({ ok: false, reason: 'ended' });
    expect(camTrack5.listenerCount()).toBe(0);
    expect(controller.getState().camera.status).toBe('off');

    // 6. Leaving during ready/previewing notification prevents returning ok:true with an ended track
    const micTrack = createFakeTrack('audio', 'mic-leave-on-ready');
    const unsubLeaveOnReady = controller.subscribe((state) => {
      if (state.mic.status === 'ready') {
        controller.leave();
      }
    });
    const micPromise = controller.requestMic({ userGesture: true });
    fake.pending[5].resolve(createFakeStream([micTrack]));
    const micResult = await micPromise;
    unsubLeaveOnReady();

    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(micTrack.readyState).toBe('ended');
    expect(micResult).toEqual({ ok: false, reason: 'cancelled' });
    expect(controller.getState().role).toBe('none');

    controller.enter({ role: 'seated', inCall: true });
    const camTrack6 = createFakeTrack('video', 'cam-ended-on-preview-notify');
    const unsubEndOnPreview = controller.subscribe((state) => {
      if (state.camera.status === 'previewing') {
        camTrack6.emitEnded();
      }
    });
    const preview6 = controller.requestCameraPreview({ userGesture: true });
    fake.pending[6].resolve(createFakeStream([camTrack6]));
    const preview6Result = await preview6;
    unsubEndOnPreview();

    expect(preview6Result).toEqual({ ok: false, reason: 'ended' });
    expect(controller.getState().camera.status).toBe('off');

    controller.dispose();
  });
});

describe('Spec 086A review: videoVisibility delayed timer elapsed-time reconciliation', () => {
  it('suppresses a new screen publication arriving at 61 hidden seconds before a delayed timer fires without duplicate updates', () => {
    const clock = createDelayedClockAndTimers(1_000);
    const events: Array<{ id: string; subscribed: boolean; source: RemotePublicationSource }> = [];
    const policy = createVideoVisibilityPolicy({
      now: clock.now,
      timers: clock.timers,
      onSubscriptionChange: (id, subscribed, source) => {
        events.push({ id, subscribed, source });
      },
    });

    policy.upsertPublication({ id: 'aud-1', source: 'audio', eligible: true });
    policy.upsertPublication({ id: 'cam-1', source: 'camera', eligible: true, visible: true });
    policy.upsertPublication({ id: 'scr-1', source: 'screen', eligible: true, visible: true });
    events.length = 0;

    policy.setHidden(true);
    expect(clock.pendingTimerCount()).toBe(1);

    // Simulate browser timer throttling: 61 continuous hidden seconds elapse, timer has NOT fired yet
    clock.advanceClockOnly(61_000);
    expect(clock.pendingTimerCount()).toBe(1);

    // New eligible visible screen publication arrives at 61s before delayed timer fires
    policy.upsertPublication({ id: 'scr-late', source: 'screen', eligible: true, visible: true });

    expect(policy.getState().videoSuppressed).toBe(true);
    expect(policy.getState().subscribedIds).toEqual(['aud-1']);
    expect(events).toEqual([
      { id: 'cam-1', subscribed: false, source: 'camera' },
      { id: 'scr-1', subscribed: false, source: 'screen' },
    ]);
    expect(clock.pendingTimerCount()).toBe(0);

    // Even if timers flush or a racing delayed timer callback still invokes, no duplicate updates occur
    clock.flushDueTimers();
    clock.invokeLastScheduledCallback();
    expect(events).toEqual([
      { id: 'cam-1', subscribed: false, source: 'camera' },
      { id: 'scr-1', subscribed: false, source: 'screen' },
    ]);
    events.length = 0;

    // Audio remains eligible immediately while suppressed
    policy.upsertPublication({ id: 'aud-2', source: 'audio', eligible: true });
    expect(events).toEqual([{ id: 'aud-2', subscribed: true, source: 'audio' }]);
    events.length = 0;

    // Returning to visible restores eligible visible video including the screen published at 61s
    policy.setHidden(false);
    expect(policy.getState().videoSuppressed).toBe(false);
    expect(events).toEqual([
      { id: 'cam-1', subscribed: true, source: 'camera' },
      { id: 'scr-1', subscribed: true, source: 'screen' },
      { id: 'scr-late', subscribed: true, source: 'screen' },
    ]);
    expect(policy.getState().subscribedIds).toEqual(['aud-1', 'cam-1', 'scr-1', 'scr-late', 'aud-2']);

    policy.dispose();
  });

  it('preserves strict >60s threshold and reconciles visibility, eligibility, and audio updates at >60s without duplicates', () => {
    const clock = createDelayedClockAndTimers(1_000);
    const events: Array<{ id: string; subscribed: boolean; source: RemotePublicationSource }> = [];
    const policy = createVideoVisibilityPolicy({
      now: clock.now,
      timers: clock.timers,
      onSubscriptionChange: (id, subscribed, source) => {
        events.push({ id, subscribed, source });
      },
    });

    policy.upsertPublication({ id: 'aud-1', source: 'audio', eligible: true });
    events.length = 0;

    policy.setHidden(true);

    // At 59s before timer fires: new screen publication subscribes normally
    clock.advanceClockOnly(59_000);
    policy.upsertPublication({ id: 'scr-59', source: 'screen', eligible: true, visible: true });
    expect(policy.getState().videoSuppressed).toBe(false);
    expect(events).toEqual([{ id: 'scr-59', subscribed: true, source: 'screen' }]);
    events.length = 0;

    // At exact 60s (60_000ms) before timer fires: STILL strictly not suppressed
    clock.advanceClockOnly(1_000);
    policy.upsertPublication({ id: 'scr-60', source: 'screen', eligible: true, visible: true });
    expect(policy.getState().videoSuppressed).toBe(false);
    expect(events).toEqual([{ id: 'scr-60', subscribed: true, source: 'screen' }]);
    expect(clock.pendingTimerCount()).toBe(1);
    events.length = 0;

    // At 60_001ms (>60s) before delayed timer fires: new screen triggers shared reconciliation without subscribing itself
    clock.advanceClockOnly(1);
    policy.upsertPublication({ id: 'scr-61', source: 'screen', eligible: true, visible: true });
    expect(policy.getState().videoSuppressed).toBe(true);
    expect(events).toEqual([
      { id: 'scr-59', subscribed: false, source: 'screen' },
      { id: 'scr-60', subscribed: false, source: 'screen' },
    ]);
    expect(clock.pendingTimerCount()).toBe(0);
    events.length = 0;

    // Remove scr-59 while hidden, return to visible -> restores only remaining eligible visible video
    policy.removePublication('scr-59');
    policy.setHidden(false);
    expect(events).toEqual([
      { id: 'scr-60', subscribed: true, source: 'screen' },
      { id: 'scr-61', subscribed: true, source: 'screen' },
    ]);
    events.length = 0;

    // Second cycle: visibility toggle of offscreen video and new audio at 61s before delayed timer fires
    policy.upsertPublication({ id: 'cam-offscreen', source: 'camera', eligible: true, visible: false });
    policy.setHidden(true);
    clock.advanceClockOnly(61_000);

    policy.setPublicationVisibility('cam-offscreen', true);
    expect(policy.getState().videoSuppressed).toBe(true);
    expect(events).toEqual([
      { id: 'scr-60', subscribed: false, source: 'screen' },
      { id: 'scr-61', subscribed: false, source: 'screen' },
    ]);
    expect(clock.pendingTimerCount()).toBe(0);
    events.length = 0;

    // Returning restores cam-offscreen alongside remaining visible screens
    policy.setHidden(false);
    expect(events).toEqual([
      { id: 'scr-60', subscribed: true, source: 'screen' },
      { id: 'scr-61', subscribed: true, source: 'screen' },
      { id: 'cam-offscreen', subscribed: true, source: 'camera' },
    ]);
    events.length = 0;

    // Third cycle: new audio arriving at 61s before delayed timer fires suppresses existing video once and subscribes audio once
    policy.setHidden(true);
    clock.advanceClockOnly(61_000);
    policy.upsertPublication({ id: 'aud-late', source: 'audio', eligible: true });
    expect(policy.getState().videoSuppressed).toBe(true);
    expect(events).toEqual([
      { id: 'scr-60', subscribed: false, source: 'screen' },
      { id: 'scr-61', subscribed: false, source: 'screen' },
      { id: 'cam-offscreen', subscribed: false, source: 'camera' },
      { id: 'aud-late', subscribed: true, source: 'audio' },
    ]);
    expect(policy.getState().subscribedIds).toEqual(['aud-1', 'aud-late']);
    expect(clock.pendingTimerCount()).toBe(0);

    // Racing timer callback emits zero duplicate updates
    clock.invokeLastScheduledCallback();
    expect(events).toHaveLength(4);

    policy.dispose();
  });
});
