import { useCallback, useRef, useState } from 'react';
import { CAMERA_LIMIT_TEXT } from '../state/entry';

interface LocalMediaState {
  isMicOn: boolean;
  isCameraOn: boolean;
}

interface UseLocalMediaOptions {
  onMediaChange?: (media: LocalMediaState) => void;
  onError?: (message: string) => void;
  canUseCamera?: () => boolean;
}

type Kind = 'mic' | 'camera';

const REFUSED_TEXT = 'Camera/mic permission denied. You can still join but media will be off.';
const MISSING_TEXT: Record<Kind, string> = {
  mic: 'No microphone found.',
  camera: 'No camera found.',
};
const tracksOf = (stream: MediaStream | null, kind: Kind): MediaStreamTrack[] =>
  (kind === 'mic' ? stream?.getAudioTracks() : stream?.getVideoTracks()) ?? [];

export function useLocalMedia({
  onMediaChange,
  onError,
  canUseCamera,
}: UseLocalMediaOptions = {}) {
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const mediaStateRef = useRef<LocalMediaState>({ isMicOn: false, isCameraOn: false });
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  // What the person asked for last. Only a click raises a wish; a late answer never does.
  const wishesRef = useRef<Record<Kind, boolean>>({ mic: false, camera: false });
  const pendingRef = useRef<Record<Kind, boolean>>({ mic: false, camera: false });
  const generationRef = useRef(0);

  const onMediaChangeRef = useRef(onMediaChange);
  onMediaChangeRef.current = onMediaChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const canUseCameraRef = useRef(canUseCamera);
  canUseCameraRef.current = canUseCamera;

  const publish = useCallback((next: LocalMediaState, report = true) => {
    mediaStateRef.current = next;
    setIsMicOn(next.isMicOn);
    setIsCameraOn(next.isCameraOn);
    if (report) onMediaChangeRef.current?.(next);
  }, []);

  const cameraAllowed = useCallback(() => {
    if (canUseCameraRef.current?.() ?? true) return true;
    wishesRef.current.camera = false;
    onErrorRef.current?.(CAMERA_LIMIT_TEXT);
    return false;
  }, []);

  const stopLocalStream = useCallback(() => {
    generationRef.current += 1;
    wishesRef.current = { mic: false, camera: false };
    pendingRef.current = { mic: false, camera: false };
    publish({ isMicOn: false, isCameraOn: false }, false);
    // Every granted track is either in this stream or was stopped when it arrived.
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }, [publish]);

  const addGranted = useCallback(
    (granted: MediaStream, asked: Kind[]) => {
      const kept: Kind[] = [];
      const unwanted: MediaStreamTrack[] = [];
      for (const kind of asked) {
        if (wishesRef.current[kind] && (kind === 'mic' || cameraAllowed())) kept.push(kind);
        else unwanted.push(...tracksOf(granted, kind));
      }
      unwanted.forEach((track) => track.stop());
      if (!kept.length) return;

      const stream = localStreamRef.current;
      if (stream) {
        kept.forEach((kind) => tracksOf(granted, kind).forEach((track) => stream.addTrack(track)));
      } else {
        unwanted.forEach((track) => granted.removeTrack(track));
        localStreamRef.current = granted;
      }
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      publish({
        isMicOn: mediaStateRef.current.isMicOn || kept.includes('mic'),
        isCameraOn: mediaStateRef.current.isCameraOn || kept.includes('camera'),
      });
    },
    [cameraAllowed, publish],
  );

  const acquire = useCallback(
    async (kinds: Kind[]): Promise<void> => {
      const generation = generationRef.current;
      kinds.forEach((kind) => (pendingRef.current[kind] = true));
      try {
        const granted = await navigator.mediaDevices.getUserMedia({
          audio: kinds.includes('mic'),
          video: kinds.includes('camera'),
        });
        if (generation !== generationRef.current) {
          granted.getTracks().forEach((track) => track.stop());
          return;
        }
        kinds.forEach((kind) => (pendingRef.current[kind] = false));
        addGranted(granted, kinds);
      } catch (error) {
        if (generation !== generationRef.current) return;
        kinds.forEach((kind) => (pendingRef.current[kind] = false));
        const missing = error instanceof DOMException && error.name === 'NotFoundError';
        if (missing && kinds.length > 1) {
          // One device is missing: ask for each alone, so that the other still works.
          for (const kind of kinds) {
            if (generation === generationRef.current && wishesRef.current[kind]) {
              await acquire([kind]);
            }
          }
          return;
        }
        kinds.forEach((kind) => (wishesRef.current[kind] = false));
        onErrorRef.current?.(missing ? MISSING_TEXT[kinds[0]] : REFUSED_TEXT);
      }
    },
    [addGranted],
  );

  const setEnabled = useCallback(
    (kind: Kind, enabled: boolean) => {
      wishesRef.current[kind] = enabled;
      tracksOf(localStreamRef.current, kind).forEach((track) => {
        // Camera off switches the device off. A muted mic keeps its track, so unmuting is instant.
        if (kind === 'camera' && !enabled) {
          track.stop();
          localStreamRef.current?.removeTrack(track);
        } else track.enabled = enabled;
      });
      publish({
        ...mediaStateRef.current,
        [kind === 'mic' ? 'isMicOn' : 'isCameraOn']: enabled,
      });
    },
    [publish],
  );

  const requestMedia = useCallback(
    async (wanted: { mic: boolean; camera: boolean }) => {
      const missing: Kind[] = [];
      for (const kind of ['mic', 'camera'] as const) {
        if (!wanted[kind] || (kind === 'camera' && !cameraAllowed())) continue;
        wishesRef.current[kind] = true;
        if (tracksOf(localStreamRef.current, kind).length) setEnabled(kind, true);
        else if (!pendingRef.current[kind]) missing.push(kind);
      }
      if (missing.length) await acquire(missing);
    },
    [acquire, cameraAllowed, setEnabled],
  );

  const toggle = useCallback(
    (kind: Kind) => {
      const isOn = kind === 'mic' ? mediaStateRef.current.isMicOn : mediaStateRef.current.isCameraOn;
      // While the prompt is open, a click only changes what is wanted.
      if (pendingRef.current[kind]) wishesRef.current[kind] = !wishesRef.current[kind];
      else if (isOn) setEnabled(kind, false);
      else void requestMedia({ mic: kind === 'mic', camera: kind === 'camera' });
    },
    [requestMedia, setEnabled],
  );

  const toggleMic = useCallback(() => toggle('mic'), [toggle]);
  const toggleCamera = useCallback(() => toggle('camera'), [toggle]);

  const muteMic = useCallback(() => {
    wishesRef.current.mic = false;
    if (mediaStateRef.current.isMicOn) setEnabled('mic', false);
  }, [setEnabled]);

  const bindLocalVideo = useCallback((el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    if (el) {
      el.srcObject = localStreamRef.current;
    }
  }, []);

  return {
    isMicOn,
    isCameraOn,
    mediaStateRef,
    localVideoRef,
    localStreamRef,
    requestMedia,
    stopLocalStream,
    toggleMic,
    toggleCamera,
    muteMic,
    bindLocalVideo,
  };
}
