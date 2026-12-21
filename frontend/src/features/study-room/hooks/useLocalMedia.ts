import { useCallback, useRef, useState } from 'react';
import type { TypedSocket } from '../../../types/socket';

export interface UseLocalMediaOptions {
  socket: TypedSocket | null;
  roomId: string | null;
  onError?: (message: string) => void;
}

export interface PreparedMedia {
  stream: MediaStream | null;
  isMicOn: boolean;
  isCameraOn: boolean;
}

export function useLocalMedia({ socket, roomId, onError }: UseLocalMediaOptions) {
  const [isMicOn, setIsMicOn] = useState(true);
  const [isCameraOn, setIsCameraOn] = useState(true);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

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

  const prepareLocalMedia = useCallback(async (): Promise<PreparedMedia> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      setIsMicOn(true);
      setIsCameraOn(true);
      return { stream, isMicOn: true, isCameraOn: true };
    } catch {
      onErrorRef.current?.('Camera/mic permission denied. You can still join but media will be off.');
      setIsMicOn(false);
      setIsCameraOn(false);
      return { stream: null, isMicOn: false, isCameraOn: false };
    }
  }, []);

  const toggleMic = useCallback(() => {
    const next = !isMicOn;
    setIsMicOn(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    if (socket && roomId) {
      socket.emit('participant:media', { roomId, isMicOn: next, isCameraOn });
    }
  }, [isCameraOn, isMicOn, roomId, socket]);

  const toggleCamera = useCallback(() => {
    const next = !isCameraOn;
    setIsCameraOn(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    if (socket && roomId) {
      socket.emit('participant:media', { roomId, isMicOn, isCameraOn: next });
    }
  }, [isCameraOn, isMicOn, roomId, socket]);

  const bindLocalVideo = useCallback((el: HTMLVideoElement | null) => {
    localVideoRef.current = el;
    if (el) {
      el.srcObject = localStreamRef.current;
    }
  }, []);

  return {
    isMicOn,
    isCameraOn,
    localVideoRef,
    localStreamRef,
    prepareLocalMedia,
    stopLocalStream,
    toggleMic,
    toggleCamera,
    bindLocalVideo,
  };
}
