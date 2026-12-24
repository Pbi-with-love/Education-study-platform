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
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const mediaStateRef = useRef<LocalMediaState>({ isMicOn: false, isCameraOn: false });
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
      if (isCancelled?.()) {
        return { stream: null, isMicOn: false, isCameraOn: false };
      }
      return { stream: null, isMicOn: false, isCameraOn: false };
    },
    [],
  );

  const requestMedia = useCallback(async (wanted: { mic: boolean; camera: boolean }) => {
    if (!wanted.mic && !wanted.camera) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: wanted.mic,
        video: wanted.camera,
      });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      const next = {
        isMicOn: wanted.mic,
        isCameraOn: wanted.camera,
      };
      mediaStateRef.current = next;
      setIsMicOn(next.isMicOn);
      setIsCameraOn(next.isCameraOn);
      onMediaChangeRef.current?.(next);
    } catch {
      onErrorRef.current?.(
        'Camera/mic permission denied. You can still join but media will be off.',
      );
      mediaStateRef.current = { isMicOn: false, isCameraOn: false };
      setIsMicOn(false);
      setIsCameraOn(false);
    }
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
