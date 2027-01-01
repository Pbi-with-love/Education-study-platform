export type LocalDeviceRole = 'none' | 'watch' | 'seated';

export type LocalDeviceSource = 'mic' | 'camera';

export type LocalDeviceErrorCode = 'denied' | 'busy' | 'unavailable' | 'failed';

export interface LocalDeviceError {
  readonly code: LocalDeviceErrorCode;
  readonly retryable: true;
  readonly name?: string;
}

export type LocalDeviceRefusalReason =
  | 'disposed'
  | 'watch_cannot_capture'
  | 'no_authority'
  | 'gesture_required'
  | 'already_requesting'
  | 'already_active'
  | 'not_previewing'
  | 'cancelled'
  | 'ended'
  | 'error';

export interface LocalMediaTrackLike {
  readonly id?: string;
  readonly kind: string;
  readonly readyState: string;
  stop(): void;
  addEventListener(type: 'ended', listener: () => void): void;
  removeEventListener(type: 'ended', listener: () => void): void;
}

export interface LocalMediaStreamLike {
  getTracks(): LocalMediaTrackLike[];
  getAudioTracks?(): LocalMediaTrackLike[];
  getVideoTracks?(): LocalMediaTrackLike[];
}

export interface MediaDevicesLike {
  getUserMedia(constraints: { audio: boolean; video: boolean }): Promise<LocalMediaStreamLike>;
}

export interface MicDeviceState {
  readonly status: 'off' | 'requesting' | 'ready';
  readonly track: LocalMediaTrackLike | null;
  readonly error: LocalDeviceError | null;
}

export interface CameraDeviceState {
  readonly status: 'off' | 'requesting' | 'previewing' | 'shared';
  readonly previewTrack: LocalMediaTrackLike | null;
  readonly sharedTrack: LocalMediaTrackLike | null;
  readonly error: LocalDeviceError | null;
}

export interface LocalDevicesState {
  readonly role: LocalDeviceRole;
  readonly canCapture: boolean;
  readonly disposed: boolean;
  readonly mic: MicDeviceState;
  readonly camera: CameraDeviceState;
}

export type LocalDeviceActionResult =
  | { readonly ok: true; readonly track: LocalMediaTrackLike }
  | { readonly ok: false; readonly reason: Exclude<LocalDeviceRefusalReason, 'error'> }
  | { readonly ok: false; readonly reason: 'error'; readonly error: LocalDeviceError };

export interface LocalDeviceControllerOptions {
  readonly mediaDevices?: MediaDevicesLike | null;
  readonly onCameraShare?: (track: LocalMediaTrackLike) => void;
}

const ERROR_CODE_BY_NAME: Record<string, LocalDeviceErrorCode> = {
  NotAllowedError: 'denied',
  PermissionDeniedError: 'denied',
  SecurityError: 'denied',
  NotReadableError: 'busy',
  TrackStartError: 'busy',
  AbortError: 'busy',
  NotFoundError: 'unavailable',
  DevicesNotFoundError: 'unavailable',
  OverconstrainedError: 'unavailable',
};

/** Maps a DOM/media exception to a stable, retryable semantic device error. */
export function classifyMediaDeviceError(error: unknown): LocalDeviceError {
  const name =
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    typeof error.name === 'string' &&
    error.name.length > 0
      ? error.name
      : undefined;

  const code = name ? (ERROR_CODE_BY_NAME[name] ?? 'failed') : 'failed';
  return name ? { code, retryable: true, name } : { code, retryable: true };
}

interface TrackHandle {
  readonly track: LocalMediaTrackLike;
  readonly onEnded: () => void;
}

function stopStreamTracks(stream: LocalMediaStreamLike, keep?: LocalMediaTrackLike): void {
  for (const track of stream.getTracks()) {
    if (track !== keep) {
      track.stop();
    }
  }
}

function releaseTrackHandle(handle: TrackHandle | null): void {
  if (!handle) return;
  // Detach before stop() so the controller never reacts to its own intentional teardown.
  handle.track.removeEventListener('ended', handle.onEnded);
  handle.track.stop();
}

/**
 * Provider-independent controller for local mic and camera capture lifecycle.
 * Starts inert and enforces explicit seated user gestures and single-source isolation.
 */
export function createLocalDeviceController(options: LocalDeviceControllerOptions = {}) {
  const mediaDevices = options.mediaDevices ?? null;
  const listeners = new Set<(state: LocalDevicesState) => void>();

  let role: LocalDeviceRole = 'none';
  let canCapture = false;
  let disposed = false;

  let mic: MicDeviceState = { status: 'off', track: null, error: null };
  let camera: CameraDeviceState = {
    status: 'off',
    previewTrack: null,
    sharedTrack: null,
    error: null,
  };

  let micToken = 0;
  let cameraToken = 0;
  let micHandle: TrackHandle | null = null;
  let cameraHandle: TrackHandle | null = null;

  function getState(): LocalDevicesState {
    return {
      role,
      canCapture,
      disposed,
      mic: { ...mic },
      camera: { ...camera },
    };
  }

  function notify(): void {
    const snapshot = getState();
    for (const listener of [...listeners]) {
      listener(snapshot);
    }
  }

  function clearSource(source: LocalDeviceSource): boolean {
    if (source === 'mic') {
      micToken += 1;
      const hadTrack = micHandle !== null;
      releaseTrackHandle(micHandle);
      micHandle = null;
      const changed =
        hadTrack || mic.status !== 'off' || mic.track !== null || mic.error !== null;
      mic = { status: 'off', track: null, error: null };
      return changed;
    }

    cameraToken += 1;
    const hadTrack = cameraHandle !== null;
    releaseTrackHandle(cameraHandle);
    cameraHandle = null;
    const changed =
      hadTrack ||
      camera.status !== 'off' ||
      camera.previewTrack !== null ||
      camera.sharedTrack !== null ||
      camera.error !== null;
    camera = { status: 'off', previewTrack: null, sharedTrack: null, error: null };
    return changed;
  }

  function resetAll(nextRole: LocalDeviceRole, nextCanCapture: boolean): void {
    if (disposed) return;
    const micChanged = clearSource('mic');
    const cameraChanged = clearSource('camera');
    const contextChanged = role !== nextRole || canCapture !== nextCanCapture;
    role = nextRole;
    canCapture = nextCanCapture;
    if (micChanged || cameraChanged || contextChanged) {
      notify();
    }
  }

  function checkGestureAuthority(userGesture: boolean): LocalDeviceActionResult | null {
    if (disposed) return { ok: false, reason: 'disposed' };
    if (role === 'watch') return { ok: false, reason: 'watch_cannot_capture' };
    if (!canCapture) return { ok: false, reason: 'no_authority' };
    if (!userGesture) return { ok: false, reason: 'gesture_required' };
    return null;
  }

  function setSourceError(source: LocalDeviceSource, error: LocalDeviceError): void {
    if (source === 'mic') {
      mic = { status: 'off', track: null, error };
    } else {
      camera = { status: 'off', previewTrack: null, sharedTrack: null, error };
    }
    notify();
  }

  async function requestSource(
    source: LocalDeviceSource,
    input: { userGesture: boolean },
  ): Promise<LocalDeviceActionResult> {
    const refusal = checkGestureAuthority(input.userGesture);
    if (refusal) return refusal;

    const currentStatus = source === 'mic' ? mic.status : camera.status;
    if (currentStatus === 'requesting') {
      return { ok: false, reason: 'already_requesting' };
    }
    if (currentStatus !== 'off') {
      return { ok: false, reason: 'already_active' };
    }

    if (!mediaDevices) {
      const error: LocalDeviceError = { code: 'unavailable', retryable: true };
      setSourceError(source, error);
      return { ok: false, reason: 'error', error };
    }

    const token = source === 'mic' ? ++micToken : ++cameraToken;
    if (source === 'mic') {
      mic = { status: 'requesting', track: null, error: null };
    } else {
      camera = { status: 'requesting', previewTrack: null, sharedTrack: null, error: null };
    }
    notify();

    const isStale = () =>
      disposed || !canCapture || role !== 'seated' || token !== (source === 'mic' ? micToken : cameraToken);

    if (isStale()) {
      return { ok: false, reason: 'cancelled' };
    }

    let stream: LocalMediaStreamLike;
    try {
      stream = await mediaDevices.getUserMedia(
        source === 'mic' ? { audio: true, video: false } : { audio: false, video: true },
      );
    } catch (err) {
      if (isStale()) {
        return { ok: false, reason: 'cancelled' };
      }
      const error = classifyMediaDeviceError(err);
      setSourceError(source, error);
      return { ok: false, reason: 'error', error };
    }

    if (isStale()) {
      stopStreamTracks(stream);
      return { ok: false, reason: 'cancelled' };
    }

    const expectedKind = source === 'mic' ? 'audio' : 'video';
    const matched = stream.getTracks().find((track) => track.kind === expectedKind);
    stopStreamTracks(stream, matched);

    if (!matched) {
      const error: LocalDeviceError = { code: 'unavailable', retryable: true };
      setSourceError(source, error);
      return { ok: false, reason: 'error', error };
    }

    if (matched.readyState === 'ended') {
      matched.stop();
      if (source === 'mic') {
        mic = { status: 'off', track: null, error: null };
      } else {
        camera = { status: 'off', previewTrack: null, sharedTrack: null, error: null };
      }
      notify();
      return { ok: false, reason: 'ended' };
    }

    const onEnded = () => {
      if (disposed) return;
      if (source === 'mic') {
        if (micHandle?.track !== matched) return;
        matched.removeEventListener('ended', onEnded);
        micHandle = null;
        mic = { status: 'off', track: null, error: null };
        notify();
      } else {
        if (cameraHandle?.track !== matched) return;
        matched.removeEventListener('ended', onEnded);
        cameraHandle = null;
        camera = { status: 'off', previewTrack: null, sharedTrack: null, error: null };
        notify();
      }
    };

    matched.addEventListener('ended', onEnded);
    const handle: TrackHandle = { track: matched, onEnded };
    if (source === 'mic') {
      micHandle = handle;
      mic = { status: 'ready', track: matched, error: null };
    } else {
      cameraHandle = handle;
      camera = { status: 'previewing', previewTrack: matched, sharedTrack: null, error: null };
    }
    notify();

    const isHoldingMatched = () =>
      source === 'mic'
        ? micHandle?.track === matched && mic.status === 'ready' && mic.track === matched
        : cameraHandle?.track === matched &&
          (camera.status === 'previewing' || camera.status === 'shared') &&
          camera.previewTrack === matched;

    if (isStale()) {
      return { ok: false, reason: 'cancelled' };
    }
    if (matched.readyState === 'ended' || !isHoldingMatched()) {
      if (
        (source === 'mic' && micHandle?.track === matched) ||
        (source === 'camera' && cameraHandle?.track === matched)
      ) {
        if (clearSource(source)) {
          notify();
        }
      }
      return { ok: false, reason: 'ended' };
    }

    return { ok: true, track: matched };
  }

  return {
    getState,

    subscribe(listener: (state: LocalDevicesState) => void): () => void {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    enter(context: { role: 'watch' | 'seated'; inCall: boolean }): void {
      resetAll(context.role, context.role === 'seated' && context.inCall);
    },

    requestMic(input: { userGesture: boolean }): Promise<LocalDeviceActionResult> {
      return requestSource('mic', input);
    },

    requestCameraPreview(input: { userGesture: boolean }): Promise<LocalDeviceActionResult> {
      return requestSource('camera', input);
    },

    shareCamera(input: { userGesture: boolean }): LocalDeviceActionResult {
      const refusal = checkGestureAuthority(input.userGesture);
      if (refusal) return refusal;
      if (camera.status === 'shared') {
        return { ok: false, reason: 'already_active' };
      }
      if (camera.status !== 'previewing' || !camera.previewTrack) {
        return { ok: false, reason: 'not_previewing' };
      }
      const track = camera.previewTrack;
      if (track.readyState === 'ended' || cameraHandle?.track !== track) {
        if (clearSource('camera')) {
          notify();
        }
        return { ok: false, reason: 'ended' };
      }

      const token = cameraToken;
      camera = {
        status: 'shared',
        previewTrack: track,
        sharedTrack: track,
        error: null,
      };
      notify();

      if (disposed || !canCapture || role !== 'seated' || cameraToken !== token) {
        return { ok: false, reason: 'cancelled' };
      }
      if (
        track.readyState === 'ended' ||
        cameraHandle?.track !== track ||
        camera.status !== 'shared' ||
        camera.sharedTrack !== track
      ) {
        if (
          cameraHandle?.track === track ||
          camera.previewTrack === track ||
          camera.sharedTrack === track
        ) {
          if (clearSource('camera')) {
            notify();
          }
        }
        return { ok: false, reason: 'ended' };
      }

      options.onCameraShare?.(track);
      return { ok: true, track };
    },

    stopSource(source: LocalDeviceSource): void {
      if (disposed) return;
      if (clearSource(source)) {
        notify();
      }
    },

    leave(): void {
      resetAll('none', false);
    },

    loseAuthority(): void {
      resetAll(role, false);
    },

    handleReconnect(): void {
      resetAll(role, false);
    },

    dispose(): void {
      if (disposed) return;
      clearSource('mic');
      clearSource('camera');
      role = 'none';
      canCapture = false;
      disposed = true;
      notify();
      listeners.clear();
    },
  };
}
