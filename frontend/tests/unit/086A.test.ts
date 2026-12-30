import { describe, expect, it, vi } from 'vitest';
import {
  classifyMediaDeviceError,
  createLocalDeviceController,
  type LocalDeviceError,
  type LocalDevicesState,
  type LocalMediaStreamLike,
  type LocalMediaTrackLike,
  type MediaDevicesLike,
} from '../../src/features/room/media/localDevices';
import {
  createVideoVisibilityPolicy,
  DEFAULT_HIDDEN_VIDEO_SUPPRESSION_MS,
  shouldSubscribeRemotePublication,
  type RemotePublicationSource,
  type VisibilitySourceLike,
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
  const calls: Array<{ audio: boolean; video: boolean }> = [];
  const getUserMedia = vi.fn((constraints: { audio: boolean; video: boolean }) => {
    calls.push({ ...constraints });
    return new Promise<LocalMediaStreamLike>((resolve, reject) => {
      pending.push({ constraints: { ...constraints }, resolve, reject });
    });
  });
  const mediaDevices: MediaDevicesLike = { getUserMedia };
  return { mediaDevices, getUserMedia, pending, calls };
}

function makeDomError(name: string, message = name): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

function createFakeClockAndTimers(startMs = 1_000) {
  let currentMs = startMs;
  let nextId = 1;
  const active = new Map<number, { dueMs: number; callback: () => void }>();

  const timers: VisibilityTimersLike = {
    setTimeout: vi.fn((callback: () => void, delayMs: number) => {
      const id = nextId++;
      active.set(id, { dueMs: currentMs + delayMs, callback });
      return id;
    }),
    clearTimeout: vi.fn((handle: unknown) => {
      if (typeof handle === 'number') {
        active.delete(handle);
      }
    }),
  };

  function advanceBy(ms: number) {
    const targetMs = currentMs + ms;
    while (true) {
      let nextEntry: [number, { dueMs: number; callback: () => void }] | null = null;
      for (const entry of active.entries()) {
        if (entry[1].dueMs <= targetMs) {
          if (!nextEntry || entry[1].dueMs < nextEntry[1].dueMs) {
            nextEntry = entry;
          }
        }
      }
      if (!nextEntry) break;
      const [id, item] = nextEntry;
      active.delete(id);
      currentMs = item.dueMs;
      item.callback();
    }
    currentMs = targetMs;
  }

  return {
    now: () => currentMs,
    timers,
    advanceBy,
    activeTimerCount: () => active.size,
  };
}

function createFakeVisibilitySource(initialHidden = false) {
  let hidden = initialHidden;
  const listeners = new Set<() => void>();

  const addEventListener = vi.fn((_type: 'visibilitychange', listener: () => void) => {
    listeners.add(listener);
  });
  const removeEventListener = vi.fn((_type: 'visibilitychange', listener: () => void) => {
    listeners.delete(listener);
  });

  const source: VisibilitySourceLike = {
    get hidden() {
      return hidden;
    },
    addEventListener,
    removeEventListener,
  };

  return {
    source,
    addEventListener,
    removeEventListener,
    listenerCount: () => listeners.size,
    emitChange(nextHidden: boolean) {
      hidden = nextHidden;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

describe('Spec 086A: localDevices', () => {
  it('classifies denied, busy, unavailable and generic media device errors as retryable', () => {
    expect(classifyMediaDeviceError(makeDomError('NotAllowedError'))).toEqual<LocalDeviceError>({
      code: 'denied',
      retryable: true,
      name: 'NotAllowedError',
    });
    expect(classifyMediaDeviceError(makeDomError('PermissionDeniedError'))).toEqual<LocalDeviceError>({
      code: 'denied',
      retryable: true,
      name: 'PermissionDeniedError',
    });
    expect(classifyMediaDeviceError(makeDomError('SecurityError'))).toEqual<LocalDeviceError>({
      code: 'denied',
      retryable: true,
      name: 'SecurityError',
    });
    expect(classifyMediaDeviceError(makeDomError('NotReadableError'))).toEqual<LocalDeviceError>({
      code: 'busy',
      retryable: true,
      name: 'NotReadableError',
    });
    expect(classifyMediaDeviceError(makeDomError('TrackStartError'))).toEqual<LocalDeviceError>({
      code: 'busy',
      retryable: true,
      name: 'TrackStartError',
    });
    expect(classifyMediaDeviceError(makeDomError('AbortError'))).toEqual<LocalDeviceError>({
      code: 'busy',
      retryable: true,
      name: 'AbortError',
    });
    expect(classifyMediaDeviceError(makeDomError('NotFoundError'))).toEqual<LocalDeviceError>({
      code: 'unavailable',
      retryable: true,
      name: 'NotFoundError',
    });
    expect(classifyMediaDeviceError(makeDomError('OverconstrainedError'))).toEqual<LocalDeviceError>({
      code: 'unavailable',
      retryable: true,
      name: 'OverconstrainedError',
    });
    expect(classifyMediaDeviceError(new Error('Unexpected failure'))).toEqual<LocalDeviceError>({
      code: 'failed',
      retryable: true,
      name: 'Error',
    });
    expect(classifyMediaDeviceError('raw-failure')).toEqual<LocalDeviceError>({
      code: 'failed',
      retryable: true,
    });
  });

  it('starts inert, never requests devices on join or return, blocks watch and non-gesture calls, and requests single-source constraints', async () => {
    const fake = createControlledMediaDevices();
    const controller = createLocalDeviceController({ mediaDevices: fake.mediaDevices });

    // Initial inert state
    expect(controller.getState()).toEqual<LocalDevicesState>({
      role: 'none',
      canCapture: false,
      disposed: false,
      mic: { status: 'off', track: null, error: null },
      camera: { status: 'off', previewTrack: null, sharedTrack: null, error: null },
    });
    expect(fake.getUserMedia).not.toHaveBeenCalled();

    // Cannot capture before entering a seated call
    await expect(controller.requestMic({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'no_authority',
    });
    await expect(controller.requestCameraPreview({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'no_authority',
    });
    expect(fake.getUserMedia).not.toHaveBeenCalled();

    // Watch role can never capture even when inCall is true and gesture is explicit
    controller.enter({ role: 'watch', inCall: true });
    expect(controller.getState().role).toBe('watch');
    expect(controller.getState().canCapture).toBe(false);
    await expect(controller.requestMic({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'watch_cannot_capture',
    });
    await expect(controller.requestCameraPreview({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'watch_cannot_capture',
    });
    expect(controller.shareCamera({ userGesture: true })).toEqual({
      ok: false,
      reason: 'watch_cannot_capture',
    });
    expect(fake.getUserMedia).not.toHaveBeenCalled();

    // Seated outside call cannot capture yet
    controller.enter({ role: 'seated', inCall: false });
    expect(controller.getState().role).toBe('seated');
    expect(controller.getState().canCapture).toBe(false);
    await expect(controller.requestMic({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'no_authority',
    });
    expect(fake.getUserMedia).not.toHaveBeenCalled();

    // Joining as seated caller starts inert without requesting permission
    controller.enter({ role: 'seated', inCall: true });
    expect(controller.getState().canCapture).toBe(true);
    expect(controller.getState().mic.status).toBe('off');
    expect(controller.getState().camera.status).toBe('off');
    expect(fake.getUserMedia).not.toHaveBeenCalled();

    // Programmatic / non-gesture calls are refused
    await expect(controller.requestMic({ userGesture: false })).resolves.toEqual({
      ok: false,
      reason: 'gesture_required',
    });
    await expect(controller.requestCameraPreview({ userGesture: false })).resolves.toEqual({
      ok: false,
      reason: 'gesture_required',
    });
    expect(fake.getUserMedia).not.toHaveBeenCalled();

    // Mic requests audio alone
    const micTrack = createFakeTrack('audio', 'mic-1');
    const micPromise = controller.requestMic({ userGesture: true });
    expect(fake.calls).toEqual([{ audio: true, video: false }]);
    expect(controller.getState().mic.status).toBe('requesting');
    fake.pending[0].resolve(createFakeStream([micTrack]));
    await expect(micPromise).resolves.toEqual({ ok: true, track: micTrack });
    expect(controller.getState().mic).toEqual({
      status: 'ready',
      track: micTrack,
      error: null,
    });

    // Camera requests video alone
    const camTrack = createFakeTrack('video', 'cam-1');
    const camPromise = controller.requestCameraPreview({ userGesture: true });
    expect(fake.calls).toEqual([
      { audio: true, video: false },
      { audio: false, video: true },
    ]);
    expect(controller.getState().camera.status).toBe('requesting');
    fake.pending[1].resolve(createFakeStream([camTrack]));
    await expect(camPromise).resolves.toEqual({ ok: true, track: camTrack });
    expect(controller.getState().camera.status).toBe('previewing');

    // Leaving and returning never restores devices or requests permission
    controller.leave();
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(camTrack.stop).toHaveBeenCalledTimes(1);
    controller.enter({ role: 'seated', inCall: true });
    expect(controller.getState().mic).toEqual({ status: 'off', track: null, error: null });
    expect(controller.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: null,
    });
    expect(fake.getUserMedia).toHaveBeenCalledTimes(2);

    // Direct re-entry while active stops existing tracks and stays inert without restoring
    const micTrack2 = createFakeTrack('audio', 'mic-2');
    const pMic2 = controller.requestMic({ userGesture: true });
    fake.pending[2].resolve(createFakeStream([micTrack2]));
    await pMic2;
    controller.enter({ role: 'seated', inCall: true });
    expect(micTrack2.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState().mic).toEqual({ status: 'off', track: null, error: null });
    expect(fake.getUserMedia).toHaveBeenCalledTimes(3);
  });

  it('keeps camera preview local until explicit Share camera gesture, and stops capture on cancel or disable', async () => {
    const fake = createControlledMediaDevices();
    const onCameraShare = vi.fn<(track: LocalMediaTrackLike) => void>();
    const controller = createLocalDeviceController({
      mediaDevices: fake.mediaDevices,
      onCameraShare,
    });
    controller.enter({ role: 'seated', inCall: true });

    // Share camera does nothing before preview exists
    expect(controller.shareCamera({ userGesture: true })).toEqual({
      ok: false,
      reason: 'not_previewing',
    });
    expect(fake.getUserMedia).not.toHaveBeenCalled();
    expect(onCameraShare).not.toHaveBeenCalled();

    // Preview camera stays local
    const previewTrack1 = createFakeTrack('video', 'cam-preview-1');
    const previewPromise1 = controller.requestCameraPreview({ userGesture: true });
    fake.pending[0].resolve(createFakeStream([previewTrack1]));
    await previewPromise1;

    expect(controller.getState().camera).toEqual({
      status: 'previewing',
      previewTrack: previewTrack1,
      sharedTrack: null,
      error: null,
    });
    expect(onCameraShare).not.toHaveBeenCalled();

    // Share camera without explicit gesture is refused and keeps preview local
    expect(controller.shareCamera({ userGesture: false })).toEqual({
      ok: false,
      reason: 'gesture_required',
    });
    expect(controller.getState().camera.status).toBe('previewing');
    expect(controller.getState().camera.sharedTrack).toBeNull();
    expect(onCameraShare).not.toHaveBeenCalled();

    // Cancelling preview stops capture and prevents stale share
    controller.stopSource('camera');
    expect(previewTrack1.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: null,
    });
    expect(controller.shareCamera({ userGesture: true })).toEqual({
      ok: false,
      reason: 'not_previewing',
    });
    expect(onCameraShare).not.toHaveBeenCalled();

    // Preview again then explicitly share camera
    const previewTrack2 = createFakeTrack('video', 'cam-preview-2');
    const previewPromise2 = controller.requestCameraPreview({ userGesture: true });
    fake.pending[1].resolve(createFakeStream([previewTrack2]));
    await previewPromise2;

    expect(controller.shareCamera({ userGesture: true })).toEqual({
      ok: true,
      track: previewTrack2,
    });
    expect(onCameraShare).toHaveBeenCalledTimes(1);
    expect(onCameraShare).toHaveBeenCalledWith(previewTrack2);
    expect(controller.getState().camera).toEqual({
      status: 'shared',
      previewTrack: previewTrack2,
      sharedTrack: previewTrack2,
      error: null,
    });

    // Repeated share does not re-emit or re-acquire
    expect(controller.shareCamera({ userGesture: true })).toEqual({
      ok: false,
      reason: 'already_active',
    });
    expect(onCameraShare).toHaveBeenCalledTimes(1);

    // Disabling shared camera stops the track
    controller.stopSource('camera');
    expect(previewTrack2.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: null,
    });

    // Disabling active mic stops the audio track immediately (never kept open muted)
    const micTrack = createFakeTrack('audio', 'mic-disable');
    const micPromise = controller.requestMic({ userGesture: true });
    fake.pending[2].resolve(createFakeStream([micTrack]));
    await micPromise;

    controller.stopSource('mic');
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState().mic).toEqual({ status: 'off', track: null, error: null });
  });

  it('leaves denied and busy devices off and retryable without disrupting the other source and without implicit retries', async () => {
    const fake = createControlledMediaDevices();
    const controller = createLocalDeviceController({ mediaDevices: fake.mediaDevices });
    controller.enter({ role: 'seated', inCall: true });

    // Start mic successfully first
    const micTrack = createFakeTrack('audio', 'mic-live');
    const micPromise = controller.requestMic({ userGesture: true });
    fake.pending[0].resolve(createFakeStream([micTrack]));
    await micPromise;

    // Camera permission denied does not disrupt live mic and makes no implicit retry
    const deniedCamPromise = controller.requestCameraPreview({ userGesture: true });
    fake.pending[1].reject(makeDomError('NotAllowedError', 'User denied camera'));
    await expect(deniedCamPromise).resolves.toEqual({
      ok: false,
      reason: 'error',
      error: { code: 'denied', retryable: true, name: 'NotAllowedError' },
    });

    expect(controller.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: { code: 'denied', retryable: true, name: 'NotAllowedError' },
    });
    expect(controller.getState().mic).toEqual({ status: 'ready', track: micTrack, error: null });
    expect(micTrack.stop).not.toHaveBeenCalled();
    expect(fake.getUserMedia).toHaveBeenCalledTimes(2);

    // Camera busy on explicit retry leaves mic intact and stays retryable
    const busyCamPromise = controller.requestCameraPreview({ userGesture: true });
    expect(controller.getState().camera.error).toBeNull();
    fake.pending[2].reject(makeDomError('NotReadableError', 'Camera in use'));
    await expect(busyCamPromise).resolves.toEqual({
      ok: false,
      reason: 'error',
      error: { code: 'busy', retryable: true, name: 'NotReadableError' },
    });
    expect(controller.getState().camera.error).toEqual({
      code: 'busy',
      retryable: true,
      name: 'NotReadableError',
    });
    expect(controller.getState().mic.status).toBe('ready');
    expect(fake.getUserMedia).toHaveBeenCalledTimes(3);

    // Explicit second retry succeeds and clears error
    const camTrack = createFakeTrack('video', 'cam-retry-ok');
    const okCamPromise = controller.requestCameraPreview({ userGesture: true });
    fake.pending[3].resolve(createFakeStream([camTrack]));
    await expect(okCamPromise).resolves.toEqual({ ok: true, track: camTrack });
    expect(controller.getState().camera).toEqual({
      status: 'previewing',
      previewTrack: camTrack,
      sharedTrack: null,
      error: null,
    });

    // Now disable mic, fail mic with busy, confirm camera stays previewing untouched
    controller.stopSource('mic');
    const busyMicPromise = controller.requestMic({ userGesture: true });
    fake.pending[4].reject(makeDomError('NotReadableError', 'Mic busy'));
    await expect(busyMicPromise).resolves.toEqual({
      ok: false,
      reason: 'error',
      error: { code: 'busy', retryable: true, name: 'NotReadableError' },
    });
    expect(controller.getState().camera.status).toBe('previewing');
    expect(controller.getState().camera.previewTrack).toBe(camTrack);
    expect(camTrack.stop).not.toHaveBeenCalled();
    expect(fake.getUserMedia).toHaveBeenCalledTimes(5);

    // Missing mediaDevices capability returns unavailable without throwing
    const noDevices = createLocalDeviceController({ mediaDevices: null });
    noDevices.enter({ role: 'seated', inCall: true });
    await expect(noDevices.requestMic({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'error',
      error: { code: 'unavailable', retryable: true },
    });
    expect(noDevices.getState().mic.error).toEqual({ code: 'unavailable', retryable: true });
  });

  it('handles independent overlapping sources, duplicate requests, cancelled-then-retried late captures, and stray tracks', async () => {
    const fake = createControlledMediaDevices();
    const controller = createLocalDeviceController({ mediaDevices: fake.mediaDevices });
    controller.enter({ role: 'seated', inCall: true });

    // Start overlapping mic and camera requests simultaneously
    const micReq1 = controller.requestMic({ userGesture: true });
    const camReq1 = controller.requestCameraPreview({ userGesture: true });
    expect(fake.calls).toEqual([
      { audio: true, video: false },
      { audio: false, video: true },
    ]);

    // Duplicate click while requesting does not spawn another getUserMedia call
    await expect(controller.requestMic({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'already_requesting',
    });
    expect(fake.getUserMedia).toHaveBeenCalledTimes(2);

    // Cancel camera while mic stays pending, then immediately retry camera
    controller.stopSource('camera');
    expect(controller.getState().camera.status).toBe('off');
    expect(controller.getState().mic.status).toBe('requesting');

    const camReq2 = controller.requestCameraPreview({ userGesture: true });
    expect(fake.getUserMedia).toHaveBeenCalledTimes(3);

    // Newer camera request resolves first (with a stray audio track that must be stopped)
    const camTrack2 = createFakeTrack('video', 'cam-newer');
    const strayAudio = createFakeTrack('audio', 'stray-audio');
    fake.pending[2].resolve(createFakeStream([camTrack2, strayAudio]));
    await expect(camReq2).resolves.toEqual({ ok: true, track: camTrack2 });
    expect(strayAudio.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState().camera.previewTrack).toBe(camTrack2);

    // Share newer camera track
    expect(controller.shareCamera({ userGesture: true })).toEqual({ ok: true, track: camTrack2 });

    // Late cancelled camera capture resolves AFTER newer track is shared: must stop immediately and never replace camTrack2
    const camTrack1Late = createFakeTrack('video', 'cam-late');
    fake.pending[1].resolve(createFakeStream([camTrack1Late]));
    await expect(camReq1).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(camTrack1Late.stop).toHaveBeenCalledTimes(1);
    expect(camTrack2.stop).not.toHaveBeenCalled();
    expect(controller.getState().camera).toEqual({
      status: 'shared',
      previewTrack: camTrack2,
      sharedTrack: camTrack2,
      error: null,
    });

    // Original overlapping mic resolves cleanly while camera is shared
    const micTrack1 = createFakeTrack('audio', 'mic-first');
    fake.pending[0].resolve(createFakeStream([micTrack1]));
    await expect(micReq1).resolves.toEqual({ ok: true, track: micTrack1 });
    expect(controller.getState().mic.track).toBe(micTrack1);

    // Already-active mic request is refused without extra getUserMedia call
    await expect(controller.requestMic({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'already_active',
    });
    expect(fake.getUserMedia).toHaveBeenCalledTimes(3);

    // Late rejection from a cancelled request must not clobber a newer active track
    controller.stopSource('mic');
    const micReqCancelled = controller.requestMic({ userGesture: true });
    controller.stopSource('mic');
    const micReqNewer = controller.requestMic({ userGesture: true });
    const micTrack2 = createFakeTrack('audio', 'mic-newer');
    fake.pending[4].resolve(createFakeStream([micTrack2]));
    await expect(micReqNewer).resolves.toEqual({ ok: true, track: micTrack2 });

    fake.pending[3].reject(makeDomError('NotAllowedError'));
    await expect(micReqCancelled).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(controller.getState().mic).toEqual({
      status: 'ready',
      track: micTrack2,
      error: null,
    });
    expect(micTrack2.stop).not.toHaveBeenCalled();

    // Late resolution from a cancelled request while a newer request is still pending stops immediately without breaking the newer pending request
    controller.stopSource('camera');
    const camReqStale = controller.requestCameraPreview({ userGesture: true });
    controller.stopSource('camera');
    const camReqPendingNewer = controller.requestCameraPreview({ userGesture: true });
    const camTrackStale = createFakeTrack('video', 'cam-stale-while-pending');
    fake.pending[5].resolve(createFakeStream([camTrackStale]));
    await expect(camReqStale).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(camTrackStale.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState().camera.status).toBe('requesting');

    const camTrackFresh = createFakeTrack('video', 'cam-fresh-after-stale');
    fake.pending[6].resolve(createFakeStream([camTrackFresh]));
    await expect(camReqPendingNewer).resolves.toEqual({ ok: true, track: camTrackFresh });
    expect(controller.getState().camera.previewTrack).toBe(camTrackFresh);

    // Already-ended track returned from getUserMedia is stopped and leaves source off
    controller.stopSource('mic');
    const endedOnArrival = createFakeTrack('audio', 'mic-dead', 'ended');
    const endedReq = controller.requestMic({ userGesture: true });
    fake.pending[7].resolve(createFakeStream([endedOnArrival]));
    await expect(endedReq).resolves.toEqual({ ok: false, reason: 'ended' });
    expect(endedOnArrival.stop).toHaveBeenCalledTimes(1);
    expect(controller.getState().mic.status).toBe('off');
  });

  it('stops owned tracks and cancels pending operations on leave, lost authority, reconnect and disposal, with idempotent cleanup and track-end handling', async () => {
    // 1. Track end resets only that source cleanly and allows retry
    const fake1 = createControlledMediaDevices();
    const ctrl1 = createLocalDeviceController({ mediaDevices: fake1.mediaDevices });
    ctrl1.enter({ role: 'seated', inCall: true });

    const micTrack = createFakeTrack('audio', 'mic-end-test');
    const camTrack = createFakeTrack('video', 'cam-end-test');
    const pMic = ctrl1.requestMic({ userGesture: true });
    const pCam = ctrl1.requestCameraPreview({ userGesture: true });
    fake1.pending[0].resolve(createFakeStream([micTrack]));
    fake1.pending[1].resolve(createFakeStream([camTrack]));
    await Promise.all([pMic, pCam]);
    ctrl1.shareCamera({ userGesture: true });

    expect(micTrack.listenerCount()).toBe(1);
    expect(camTrack.listenerCount()).toBe(1);

    camTrack.emitEnded();
    expect(camTrack.listenerCount()).toBe(0);
    expect(ctrl1.getState().camera).toEqual({
      status: 'off',
      previewTrack: null,
      sharedTrack: null,
      error: null,
    });
    expect(ctrl1.getState().mic).toEqual({ status: 'ready', track: micTrack, error: null });

    // 2. Lost authority stops live tracks, cancels pending captures, and blocks further capture until re-entered
    const pendingCam = ctrl1.requestCameraPreview({ userGesture: true });
    ctrl1.loseAuthority();
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(micTrack.listenerCount()).toBe(0);
    expect(ctrl1.getState().canCapture).toBe(false);
    expect(ctrl1.getState().mic.status).toBe('off');
    expect(ctrl1.getState().camera.status).toBe('off');

    const lateCamOnAuthLoss = createFakeTrack('video', 'cam-late-auth');
    fake1.pending[2].resolve(createFakeStream([lateCamOnAuthLoss]));
    await expect(pendingCam).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(lateCamOnAuthLoss.stop).toHaveBeenCalledTimes(1);
    await expect(ctrl1.requestMic({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'no_authority',
    });

    // Idempotent loseAuthority does not stop tracks again
    ctrl1.loseAuthority();
    expect(micTrack.stop).toHaveBeenCalledTimes(1);

    // 3. Reconnect stops tracks, cancels pending operations, never auto-recaptures, requires fresh enter + gesture
    ctrl1.enter({ role: 'seated', inCall: true });
    const reconnectMic = createFakeTrack('audio', 'mic-reconn');
    const pReconnMic = ctrl1.requestMic({ userGesture: true });
    fake1.pending[3].resolve(createFakeStream([reconnectMic]));
    await pReconnMic;
    const pReconnCam = ctrl1.requestCameraPreview({ userGesture: true });

    ctrl1.handleReconnect();
    expect(reconnectMic.stop).toHaveBeenCalledTimes(1);
    expect(ctrl1.getState().canCapture).toBe(false);
    expect(ctrl1.getState().mic.status).toBe('off');
    expect(ctrl1.getState().camera.status).toBe('off');
    const lateCamOnReconnect = createFakeTrack('video', 'cam-late-reconn');
    fake1.pending[4].resolve(createFakeStream([lateCamOnReconnect]));
    await expect(pReconnCam).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(lateCamOnReconnect.stop).toHaveBeenCalledTimes(1);

    // Fresh context after reconnect stays inert until explicit gesture
    ctrl1.enter({ role: 'seated', inCall: true });
    expect(fake1.getUserMedia).toHaveBeenCalledTimes(5);
    expect(ctrl1.getState().mic.status).toBe('off');

    // 4. Leave stops tracks and is idempotent
    const leaveMic = createFakeTrack('audio', 'mic-leave');
    const pLeaveMic = ctrl1.requestMic({ userGesture: true });
    fake1.pending[5].resolve(createFakeStream([leaveMic]));
    await pLeaveMic;
    const pLeaveCam = ctrl1.requestCameraPreview({ userGesture: true });

    ctrl1.leave();
    ctrl1.leave();
    expect(leaveMic.stop).toHaveBeenCalledTimes(1);
    expect(ctrl1.getState().role).toBe('none');
    expect(ctrl1.getState().canCapture).toBe(false);
    const lateCamOnLeave = createFakeTrack('video', 'cam-late-leave');
    fake1.pending[6].resolve(createFakeStream([lateCamOnLeave]));
    await expect(pLeaveCam).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(lateCamOnLeave.stop).toHaveBeenCalledTimes(1);

    // 5. Dispose stops owned tracks, cancels pending captures, detaches subscribers, and stays permanently inert
    ctrl1.enter({ role: 'seated', inCall: true });
    const disposeMic = createFakeTrack('audio', 'mic-dispose');
    const pDisposeMic = ctrl1.requestMic({ userGesture: true });
    fake1.pending[7].resolve(createFakeStream([disposeMic]));
    await pDisposeMic;
    const pDisposeCam = ctrl1.requestCameraPreview({ userGesture: true });

    const notifications: LocalDevicesState[] = [];
    const unsubscribe = ctrl1.subscribe((state) => notifications.push(state));

    ctrl1.dispose();
    const countAfterDispose = notifications.length;
    ctrl1.dispose(); // idempotent
    expect(notifications.length).toBe(countAfterDispose);
    expect(disposeMic.stop).toHaveBeenCalledTimes(1);
    expect(disposeMic.listenerCount()).toBe(0);
    expect(ctrl1.getState().disposed).toBe(true);

    const lateCamOnDispose = createFakeTrack('video', 'cam-late-dispose');
    fake1.pending[8].resolve(createFakeStream([lateCamOnDispose]));
    await expect(pDisposeCam).resolves.toEqual({ ok: false, reason: 'cancelled' });
    expect(lateCamOnDispose.stop).toHaveBeenCalledTimes(1);

    // Re-entering or requesting after dispose is permanently ignored/refused
    ctrl1.enter({ role: 'seated', inCall: true });
    await expect(ctrl1.requestMic({ userGesture: true })).resolves.toEqual({
      ok: false,
      reason: 'disposed',
    });
    expect(ctrl1.shareCamera({ userGesture: true })).toEqual({
      ok: false,
      reason: 'disposed',
    });
    expect(notifications.length).toBe(countAfterDispose);
    unsubscribe();
  });
});

describe('Spec 086A: videoVisibility', () => {
  it('evaluates pure subscription eligibility for audio, camera and screen', () => {
    expect(DEFAULT_HIDDEN_VIDEO_SUPPRESSION_MS).toBe(60_000);
    expect(
      shouldSubscribeRemotePublication({ source: 'audio', eligible: true, visible: false }, true),
    ).toBe(true);
    expect(
      shouldSubscribeRemotePublication({ source: 'audio', eligible: false, visible: true }, false),
    ).toBe(false);
    expect(
      shouldSubscribeRemotePublication({ source: 'camera', eligible: true, visible: true }, false),
    ).toBe(true);
    expect(
      shouldSubscribeRemotePublication({ source: 'camera', eligible: true, visible: true }, true),
    ).toBe(false);
    expect(
      shouldSubscribeRemotePublication({ source: 'camera', eligible: true, visible: false }, false),
    ).toBe(false);
    expect(
      shouldSubscribeRemotePublication({ source: 'screen', eligible: true, visible: true }, false),
    ).toBe(true);
    expect(
      shouldSubscribeRemotePublication({ source: 'screen', eligible: true, visible: true }, true),
    ).toBe(false);
    expect(
      shouldSubscribeRemotePublication({ source: 'screen', eligible: false, visible: true }, false),
    ).toBe(false);
  });

  it('suppresses remote camera and screen only after >60 continuous hidden seconds (59s/60s/61s) while keeping audio, seat and local capture untouched', async () => {
    const clock = createFakeClockAndTimers();
    const events: Array<{ id: string; subscribed: boolean; source: RemotePublicationSource }> = [];
    const policy = createVideoVisibilityPolicy({
      now: clock.now,
      timers: clock.timers,
      onSubscriptionChange: (id, subscribed, source) => {
        events.push({ id, subscribed, source });
      },
    });

    // Pair with local devices and a seated flag to verify neither is touched
    const fakeDevices = createControlledMediaDevices();
    const localDevices = createLocalDeviceController({ mediaDevices: fakeDevices.mediaDevices });
    const seat = { seated: true };
    localDevices.enter({ role: 'seated', inCall: true });
    const localMic = createFakeTrack('audio', 'local-mic');
    const localCam = createFakeTrack('video', 'local-cam');
    const pMic = localDevices.requestMic({ userGesture: true });
    const pCam = localDevices.requestCameraPreview({ userGesture: true });
    fakeDevices.pending[0].resolve(createFakeStream([localMic]));
    fakeDevices.pending[1].resolve(createFakeStream([localCam]));
    await Promise.all([pMic, pCam]);
    localDevices.shareCamera({ userGesture: true });

    policy.upsertPublication({ id: 'aud-1', source: 'audio', eligible: true });
    policy.upsertPublication({ id: 'cam-1', source: 'camera', eligible: true, visible: true });
    policy.upsertPublication({ id: 'scr-1', source: 'screen', eligible: true, visible: true });
    policy.upsertPublication({ id: 'cam-offscreen', source: 'camera', eligible: true, visible: false });
    policy.upsertPublication({ id: 'scr-ineligible', source: 'screen', eligible: false, visible: true });

    expect(events).toEqual([
      { id: 'aud-1', subscribed: true, source: 'audio' },
      { id: 'cam-1', subscribed: true, source: 'camera' },
      { id: 'scr-1', subscribed: true, source: 'screen' },
    ]);
    events.length = 0;

    // Tab hidden
    policy.setHidden(true);

    // 59 seconds: NOT suppressed
    clock.advanceBy(59_000);
    expect(policy.getState().videoSuppressed).toBe(false);
    expect(events).toEqual([]);

    // 60 seconds exact: STILL NOT suppressed (strictly > 60s)
    clock.advanceBy(1_000);
    expect(policy.getState().videoSuppressed).toBe(false);
    expect(events).toEqual([]);

    // 61 seconds (> 60s): remote camera and screen suppressed; audio, seat, local capture untouched
    clock.advanceBy(1_000);
    expect(policy.getState().videoSuppressed).toBe(true);
    expect(events).toEqual([
      { id: 'cam-1', subscribed: false, source: 'camera' },
      { id: 'scr-1', subscribed: false, source: 'screen' },
    ]);
    expect(policy.getState().subscribedIds).toEqual(['aud-1']);

    expect(seat.seated).toBe(true);
    expect(localMic.stop).not.toHaveBeenCalled();
    expect(localCam.stop).not.toHaveBeenCalled();
    expect(localDevices.getState().mic.status).toBe('ready');
    expect(localDevices.getState().camera.status).toBe('shared');

    localDevices.dispose();
    policy.dispose();
  });

  it('suppresses new video publications while hidden and restores only currently eligible visible video on return', () => {
    const clock = createFakeClockAndTimers();
    const events: Array<{ id: string; subscribed: boolean; source: RemotePublicationSource }> = [];
    const policy = createVideoVisibilityPolicy({
      now: clock.now,
      timers: clock.timers,
      onSubscriptionChange: (id, subscribed, source) => {
        events.push({ id, subscribed, source });
      },
    });

    policy.upsertPublication({ id: 'aud-1', source: 'audio', eligible: true });
    policy.upsertPublication({ id: 'cam-stay', source: 'camera', eligible: true, visible: true });
    policy.upsertPublication({ id: 'cam-removed', source: 'camera', eligible: true, visible: true });
    policy.upsertPublication({ id: 'cam-ineligible', source: 'camera', eligible: true, visible: true });
    policy.upsertPublication({ id: 'cam-folded', source: 'camera', eligible: true, visible: true });
    policy.upsertPublication({ id: 'scr-stay', source: 'screen', eligible: true, visible: true });
    policy.upsertPublication({ id: 'scr-revoked', source: 'screen', eligible: true, visible: true });
    events.length = 0;

    policy.setHidden(true);
    clock.advanceBy(60_001);
    expect(policy.getState().videoSuppressed).toBe(true);
    expect(events.map((e) => [e.id, e.subscribed])).toEqual([
      ['cam-stay', false],
      ['cam-removed', false],
      ['cam-ineligible', false],
      ['cam-folded', false],
      ['scr-stay', false],
      ['scr-revoked', false],
    ]);
    events.length = 0;

    // While hidden: new video publications stay suppressed; new audio subscribes immediately
    policy.upsertPublication({ id: 'cam-new-visible', source: 'camera', eligible: true, visible: true });
    policy.upsertPublication({ id: 'scr-new-visible', source: 'screen', eligible: true, visible: true });
    policy.upsertPublication({ id: 'cam-new-hidden', source: 'camera', eligible: true, visible: false });
    policy.upsertPublication({ id: 'aud-new', source: 'audio', eligible: true });

    expect(events).toEqual([{ id: 'aud-new', subscribed: true, source: 'audio' }]);
    events.length = 0;

    // Mutations while hidden: removal (including unknown id no-op), loss of eligibility, and hiding a tile
    policy.removePublication('cam-removed');
    policy.removePublication('does-not-exist');
    policy.setPublicationEligibility('cam-ineligible', false);
    policy.setPublicationVisibility('cam-folded', false);
    policy.setPublicationEligibility('scr-revoked', false);
    expect(events).toEqual([]);

    // Return to visible: restore ONLY currently eligible visible video
    policy.setHidden(false);
    expect(policy.getState().videoSuppressed).toBe(false);
    expect(events).toEqual([
      { id: 'cam-stay', subscribed: true, source: 'camera' },
      { id: 'scr-stay', subscribed: true, source: 'screen' },
      { id: 'cam-new-visible', subscribed: true, source: 'camera' },
      { id: 'scr-new-visible', subscribed: true, source: 'screen' },
    ]);
    expect(policy.getState().subscribedIds).toEqual([
      'aud-1',
      'cam-stay',
      'scr-stay',
      'cam-new-visible',
      'scr-new-visible',
      'aud-new',
    ]);

    policy.dispose();
  });

  it('handles rapid toggles, duplicate notifications, initial hidden source, and full timer/listener cleanup', () => {
    const clock = createFakeClockAndTimers();
    const visibility = createFakeVisibilitySource(false);
    const events: Array<{ id: string; subscribed: boolean; source: RemotePublicationSource }> = [];

    const policy = createVideoVisibilityPolicy({
      now: clock.now,
      timers: clock.timers,
      visibilitySource: visibility.source,
      onSubscriptionChange: (id, subscribed, source) => {
        events.push({ id, subscribed, source });
      },
    });

    expect(visibility.listenerCount()).toBe(1);
    expect(clock.activeTimerCount()).toBe(0);

    policy.upsertPublication({ id: 'cam-1', source: 'camera', eligible: true, visible: true });
    // Duplicate upsert produces no duplicate callback
    policy.upsertPublication({ id: 'cam-1', source: 'camera', eligible: true, visible: true });
    expect(events).toEqual([{ id: 'cam-1', subscribed: true, source: 'camera' }]);
    events.length = 0;

    // Rapid toggles never accumulate across visible intervals
    visibility.emitChange(true);
    clock.advanceBy(40_000);
    visibility.emitChange(false);
    expect(clock.activeTimerCount()).toBe(0);

    visibility.emitChange(true);
    clock.advanceBy(60_000);
    visibility.emitChange(false);
    clock.advanceBy(70_000);
    expect(policy.getState().videoSuppressed).toBe(false);
    expect(events).toEqual([]);

    // Duplicate visible notifications are no-ops
    visibility.emitChange(false);
    policy.setHidden(false);
    expect(events).toEqual([]);

    // Duplicate hidden notifications do not reset the 60s countdown or create extra timers
    visibility.emitChange(true);
    expect(clock.activeTimerCount()).toBe(1);
    clock.advanceBy(30_000);
    visibility.emitChange(true);
    policy.setHidden(true);
    expect(clock.activeTimerCount()).toBe(1);
    clock.advanceBy(30_000); // 60s total since first hidden
    expect(policy.getState().videoSuppressed).toBe(false);
    clock.advanceBy(1_000); // 61s total since first hidden
    expect(policy.getState().videoSuppressed).toBe(true);
    expect(events).toEqual([{ id: 'cam-1', subscribed: false, source: 'camera' }]);
    events.length = 0;

    // Return restores once; duplicate visible does not re-emit
    visibility.emitChange(false);
    visibility.emitChange(false);
    expect(events).toEqual([{ id: 'cam-1', subscribed: true, source: 'camera' }]);
    events.length = 0;

    // Dispose clears pending timer, removes visibility listener, and ignores future events (idempotently)
    visibility.emitChange(true);
    expect(clock.activeTimerCount()).toBe(1);
    policy.dispose();
    expect(clock.activeTimerCount()).toBe(0);
    expect(visibility.listenerCount()).toBe(0);
    expect(policy.getState().disposed).toBe(true);

    // Second dispose is a safe no-op
    policy.dispose();
    expect(visibility.removeEventListener).toHaveBeenCalledTimes(1);

    // Advancing past 61s or mutating after dispose emits nothing
    clock.advanceBy(70_000);
    visibility.emitChange(false);
    policy.setHidden(true);
    policy.upsertPublication({ id: 'cam-after', source: 'camera', eligible: true, visible: true });
    expect(events).toEqual([]);

    // Creating a policy while already hidden starts the continuous timer immediately
    const hiddenClock = createFakeClockAndTimers();
    const alreadyHidden = createFakeVisibilitySource(true);
    const hiddenEvents: Array<[string, boolean]> = [];
    const policyHidden = createVideoVisibilityPolicy({
      now: hiddenClock.now,
      timers: hiddenClock.timers,
      visibilitySource: alreadyHidden.source,
      onSubscriptionChange: (id, subscribed) => hiddenEvents.push([id, subscribed]),
    });
    policyHidden.upsertPublication({ id: 'cam-init', source: 'camera', eligible: true, visible: true });
    expect(hiddenEvents).toEqual([['cam-init', true]]);
    hiddenClock.advanceBy(60_000);
    expect(policyHidden.getState().videoSuppressed).toBe(false);
    hiddenClock.advanceBy(1_000);
    expect(policyHidden.getState().videoSuppressed).toBe(true);
    expect(hiddenEvents).toEqual([
      ['cam-init', true],
      ['cam-init', false],
    ]);
    policyHidden.dispose();
    expect(alreadyHidden.listenerCount()).toBe(0);
  });
});
