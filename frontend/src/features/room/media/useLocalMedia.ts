import { useCallback, useRef, useState } from 'react';

interface LocalMediaState {
  isMicOn: boolean;
  isCameraOn: boolean;
}

interface UseLocalMediaOptions {
  onMediaChange?: (media: LocalMediaState) => void;
  onError?: (message: string) => void;
}

interface PreparedMedia {
  stream: MediaStream | null;
  isMicOn: boolean;
  isCameraOn: boolean;
}

export function useLocalMedia({ onMediaChange, onError }: UseLocalMediaOptions = {}) {
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCameraOn, setIsCameraOn] = useState(true);
  const mediaStateRef = useRef<LocalMediaState>({ isMicOn: true, isCameraOn: true });
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const onMediaChangeRef = useRef(onMediaChange);
  onMediaChangeRef.current = onMediaChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const stopLocalStream = useCallback(() => {
    if (!localStreamRef.current) return;
    localStreamRef.current.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }, []);

  const prepareLocalMedia = useCallback(
    async (isCancelled?: () => boolean): Promise<PreparedMedia> => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        if (isCancelled?.()) {
          stream.getTracks().forEach((t) => t.stop());
          return { stream: null, isMicOn: false, isCameraOn: false };
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        mediaStateRef.current = { isMicOn: true, isCameraOn: true };
        setIsMicOn(true);
        setIsCameraOn(true);
        return { stream, isMicOn: true, isCameraOn: true };
      } catch {
        if (isCancelled?.()) {
          return { stream: null, isMicOn: false, isCameraOn: false };
        }
        onErrorRef.current?.(
          'Camera/mic permission denied. You can still join but media will be off.',
        );
        mediaStateRef.current = { isMicOn: false, isCameraOn: false };
        setIsMicOn(false);
        setIsCameraOn(false);
        return { stream: null, isMicOn: false, isCameraOn: false };
      }
    },
    [],
  );

  // Stub for spec 028 (media off at first, asked late); see tests/unit/useLocalMedia.test.ts.
  const requestMedia = useCallback(async (wanted: { mic: boolean; camera: boolean }) => {
    void wanted;
    throw new Error('not implemented');
  }, []);

  const toggleMic = useCallback(() => {
    const nextMic = !mediaStateRef.current.isMicOn;
    const nextState: LocalMediaState = {
      isMicOn: nextMic,
      isCameraOn: mediaStateRef.current.isCameraOn,
    };
    mediaStateRef.current = nextState;
    setIsMicOn(nextMic);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = nextMic;
    });
    onMediaChangeRef.current?.(nextState);
  }, []);

  const toggleCamera = useCallback(() => {
    const nextCam = !mediaStateRef.current.isCameraOn;
    const nextState: LocalMediaState = {
      isMicOn: mediaStateRef.current.isMicOn,
      isCameraOn: nextCam,
    };
    mediaStateRef.current = nextState;
    setIsCameraOn(nextCam);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = nextCam;
    });
    onMediaChangeRef.current?.(nextState);
  }, []);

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
    prepareLocalMedia,
    requestMedia,
    stopLocalStream,
    toggleMic,
    toggleCamera,
    bindLocalVideo,
  };
}
