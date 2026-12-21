import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { TypedSocket } from '../../../types/socket';
import { rtcConfig } from '../constants';

export interface UseWebRtcOptions {
  socket: TypedSocket | null;
  roomId: string | null;
  localStreamRef: RefObject<MediaStream | null>;
  onRemoteStream: (socketId: string, stream: MediaStream) => void;
  onPeerDisconnected: (socketId: string) => void;
}

export function useWebRtc({
  socket,
  roomId,
  localStreamRef,
  onRemoteStream,
  onPeerDisconnected,
}: UseWebRtcOptions) {
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const socketRef = useRef(socket);
  const roomIdRef = useRef(roomId);
  const onRemoteStreamRef = useRef(onRemoteStream);
  const onPeerDisconnectedRef = useRef(onPeerDisconnected);

  socketRef.current = socket;
  roomIdRef.current = roomId;
  onRemoteStreamRef.current = onRemoteStream;
  onPeerDisconnectedRef.current = onPeerDisconnected;

  const closePeer = useCallback((socketId: string) => {
    const peer = peersRef.current.get(socketId);
    if (peer) {
      peer.ontrack = null;
      peer.onicecandidate = null;
      peer.onconnectionstatechange = null;
      peer.close();
      peersRef.current.delete(socketId);
    }
  }, []);

  const teardownPeers = useCallback(() => {
    peersRef.current.forEach((pc) => {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
    });
    peersRef.current.clear();
  }, []);

  const createPeerConnection = useCallback(
    (targetSocketId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(targetSocketId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(rtcConfig);
      const localStream = localStreamRef.current;

      if (localStream) {
        localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
      }

      pc.onicecandidate = (event) => {
        if (!event.candidate || !roomIdRef.current || !socketRef.current) return;
        socketRef.current.emit('webrtc:ice-candidate', {
          roomId: roomIdRef.current,
          targetSocketId,
          candidate: event.candidate,
        });
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          onRemoteStreamRef.current(targetSocketId, stream);
        }
      };

      pc.onconnectionstatechange = () => {
        if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
          closePeer(targetSocketId);
          onPeerDisconnectedRef.current(targetSocketId);
        }
      };

      peersRef.current.set(targetSocketId, pc);
      return pc;
    },
    [closePeer, localStreamRef],
  );

  const initiateOffer = useCallback(
    async (targetSocketId: string) => {
      if (!socketRef.current || !roomIdRef.current) return;
      const pc = createPeerConnection(targetSocketId);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socketRef.current.emit('webrtc:offer', {
        roomId: roomIdRef.current,
        targetSocketId,
        description: offer,
      });
    },
    [createPeerConnection],
  );

  useEffect(() => {
    if (!socket) return;

    const handleOffer = async ({
      sourceSocketId,
      description,
    }: {
      roomId: string;
      sourceSocketId: string;
      description: RTCSessionDescriptionInit;
    }) => {
      const pc = createPeerConnection(sourceSocketId);
      await pc.setRemoteDescription(new RTCSessionDescription(description));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      if (roomIdRef.current) {
        socket.emit('webrtc:answer', {
          roomId: roomIdRef.current,
          targetSocketId: sourceSocketId,
          description: answer,
        });
      }
    };

    const handleAnswer = async ({
      sourceSocketId,
      description,
    }: {
      roomId: string;
      sourceSocketId: string;
      description: RTCSessionDescriptionInit;
    }) => {
      const pc = peersRef.current.get(sourceSocketId);
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(description));
      }
    };

    const handleIceCandidate = async ({
      sourceSocketId,
      candidate,
    }: {
      roomId: string;
      sourceSocketId: string;
      candidate: RTCIceCandidateInit;
    }) => {
      const pc = createPeerConnection(sourceSocketId);
      if (candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
    };

    socket.on('webrtc:offer', handleOffer);
    socket.on('webrtc:answer', handleAnswer);
    socket.on('webrtc:ice-candidate', handleIceCandidate);

    return () => {
      socket.off('webrtc:offer', handleOffer);
      socket.off('webrtc:answer', handleAnswer);
      socket.off('webrtc:ice-candidate', handleIceCandidate);
      teardownPeers();
    };
  }, [createPeerConnection, socket, teardownPeers]);

  return {
    peersRef,
    createPeerConnection,
    initiateOffer,
    closePeer,
    teardownPeers,
  };
}
