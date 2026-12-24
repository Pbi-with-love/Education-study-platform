import { useCallback, useRef, useState } from 'react';

interface LocalMediaState {
  isMicOn: boolean;
  isCameraOn: boolean;
}

interface UseLocalMediaOptions {
  onMediaChange?: (media: LocalMediaState) => void;
  onError?: (message: string) => void;
}

export function useLocalMedia({ onMediaChange, onError }: UseLocalMediaOptions = {}) {
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const mediaStateRef = useRef<LocalMediaState>({ isMicOn: false, isCameraOn: false });
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const wishesRef = useRef<LocalMediaState>({ isMicOn: false, isCameraOn: false });
  const generationRef = useRef(0);

  const onMediaChangeRef = useRef(onMediaChange);
  onMediaChangeRef.current = onMediaChange;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const stopLocalStream = useCallback(() => {
    generationRef.current += 1;
    wishesRef.current = { isMicOn: false, isCameraOn: false };
    mediaStateRef.current = { isMicOn: false, isCameraOn: false };
    setIsMicOn(false);
    setIsCameraOn(false);
    if (!localStreamRef.current) return;
    localStreamRef.current.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }, []);

  const requestMedia = useCallback(async (wanted: { mic: boolean; camera: boolean }) => {
    if (!wanted.mic && !wanted.camera) return;
    const generation = generationRef.current;
    wishesRef.current = {
      isMicOn: wanted.mic,
      isCameraOn: wanted.camera,
    };
    const applyStream = (stream: MediaStream) => {
      if (generation !== generationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      if (!wishesRef.current.isMicOn) {
        stream.getAudioTracks().forEach((track) => track.stop());
      }
      if (!wishesRef.current.isCameraOn) {
        stream.getVideoTracks().forEach((track) => track.stop());
      }
      const next = {
        isMicOn: wishesRef.current.isMicOn,
        isCameraOn: wishesRef.current.isCameraOn,
      };
      localStreamRef.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      mediaStateRef.current = next;
      setIsMicOn(next.isMicOn);
      setIsCameraOn(next.isCameraOn);
      onMediaChangeRef.current?.(next);
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: wanted.mic,
        video: wanted.camera,
      });
      applyStream(stream);
    } catch (error) {
      if (generation !== generationRef.current) return;
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotFoundError' && wanted.mic && wanted.camera) {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          if (generation !== generationRef.current) {
            micStream.getTracks().forEach((track) => track.stop());
            return;
          }
          try {
            const cameraStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
            if (generation !== generationRef.current) {
              micStream.getTracks().forEach((track) => track.stop());
              cameraStream.getTracks().forEach((track) => track.stop());
              return;
            }
            if ('addTrack' in micStream) {
              cameraStream.getVideoTracks().forEach((track) => micStream.addTrack(track));
            }
            wishesRef.current = { isMicOn: true, isCameraOn: true };
            applyStream(micStream);
            return;
          } catch (cameraError) {
            const cameraName = cameraError instanceof DOMException ? cameraError.name : '';
            if (cameraName === 'NotFoundError') {
              wishesRef.current = { isMicOn: true, isCameraOn: false };
              applyStream(micStream);
              return;
            }
          }
        } catch {
          // Fall through to the one combined refusal message.
        }
      }
      onErrorRef.current?.(
        'Camera/mic permission denied. You can still join but media will be off.',
      );
      mediaStateRef.current = { isMicOn: false, isCameraOn: false };
      setIsMicOn(false);
      setIsCameraOn(false);
    }
  }, []);

  const toggleMic = useCallback(() => {
    if (!localStreamRef.current?.getAudioTracks().length) {
      const next = !wishesRef.current.isMicOn;
      wishesRef.current = { ...wishesRef.current, isMicOn: next };
      if (next) void requestMedia({ mic: true, camera: wishesRef.current.isCameraOn });
      return;
    }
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
    if (!localStreamRef.current?.getVideoTracks().length) {
      const next = !wishesRef.current.isCameraOn;
      wishesRef.current = { ...wishesRef.current, isCameraOn: next };
      if (next) void requestMedia({ mic: wishesRef.current.isMicOn, camera: true });
      return;
    }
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

  const muteMic = useCallback(() => {
    wishesRef.current = { ...wishesRef.current, isMicOn: false };
    const nextState = {
      isMicOn: false,
      isCameraOn: mediaStateRef.current.isCameraOn,
    };
    mediaStateRef.current = nextState;
    setIsMicOn(false);
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = false;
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
    requestMedia,
    stopLocalStream,
    toggleMic,
    toggleCamera,
    muteMic,
    bindLocalVideo,
  };
}
