import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { LiveParticipant } from '@nexus/contracts';
import type { TypedSocket } from '../../../lib/socket';
import { rtcConfig } from '../constants';

export interface UseWebRtcOptions {
  socket: TypedSocket | null;
  roomId: string | null;
  localStreamRef: RefObject<MediaStream | null>;
  onRemoteStream: (socketId: string, stream: MediaStream) => void;
  onPeerDisconnected: (socketId: string) => void;
  participants?: LiveParticipant[];
  myUserId?: string | null;
  isLive?: boolean;
}

const REPAIR_DELAY_MS = 3_000;

export function useWebRtc({
  socket,
  roomId,
  localStreamRef,
  onRemoteStream,
  onPeerDisconnected,
  participants,
  myUserId,
  isLive = true,
}: UseWebRtcOptions) {
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const repairTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const offerTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const makingOfferRef = useRef<Set<string>>(new Set());

  const socketRef = useRef(socket);
  const roomIdRef = useRef(roomId);
  const localStreamRefRef = useRef(localStreamRef);
  const onRemoteStreamRef = useRef(onRemoteStream);
  const onPeerDisconnectedRef = useRef(onPeerDisconnected);
  const participantsRef = useRef(participants);
  const myUserIdRef = useRef(myUserId);
  const isLiveRef = useRef(isLive);

  socketRef.current = socket;
  roomIdRef.current = roomId;
  localStreamRefRef.current = localStreamRef;
  onRemoteStreamRef.current = onRemoteStream;
  onPeerDisconnectedRef.current = onPeerDisconnected;
  participantsRef.current = participants;
  myUserIdRef.current = myUserId;
  isLiveRef.current = isLive;

  const cancelRepairTimer = useCallback((socketId: string) => {
    const t = repairTimersRef.current.get(socketId);
    if (t !== undefined) {
      clearTimeout(t);
      repairTimersRef.current.delete(socketId);
    }
  }, []);

  const clearAllRepairTimers = useCallback(() => {
    repairTimersRef.current.forEach((t) => clearTimeout(t));
    repairTimersRef.current.clear();
  }, []);

  const cancelOfferTimer = useCallback((socketId: string) => {
    const t = offerTimersRef.current.get(socketId);
    if (t !== undefined) {
      clearTimeout(t);
      offerTimersRef.current.delete(socketId);
    }
  }, []);

  const clearAllOfferTimers = useCallback(() => {
    offerTimersRef.current.forEach((t) => clearTimeout(t));
    offerTimersRef.current.clear();
  }, []);

  const closePeer = useCallback(
    (socketId: string) => {
      cancelRepairTimer(socketId);
      cancelOfferTimer(socketId);
      makingOfferRef.current.delete(socketId);
      const peer = peersRef.current.get(socketId);
      if (peer) {
        peer.ontrack = null;
        peer.onicecandidate = null;
        peer.onconnectionstatechange = null;
        peer.close();
        peersRef.current.delete(socketId);
      }
    },
    [cancelOfferTimer, cancelRepairTimer],
  );

  const teardownPeers = useCallback(() => {
    clearAllRepairTimers();
    clearAllOfferTimers();
    makingOfferRef.current.clear();
    peersRef.current.forEach((pc) => {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
    });
    peersRef.current.clear();
  }, [clearAllOfferTimers, clearAllRepairTimers]);

  const scheduleRepairFor = useCallback(
    (targetSocketId: string, initiateOfferFn: (id: string) => Promise<void>) => {
      if (peersRef.current.has(targetSocketId) || repairTimersRef.current.has(targetSocketId)) {
        return;
      }
      const timer = setTimeout(() => {
        repairTimersRef.current.delete(targetSocketId);
        if (!isLiveRef.current || !socketRef.current || !roomIdRef.current) return;
        if (peersRef.current.has(targetSocketId)) return;
        const list = participantsRef.current;
        if (list) {
          const stillConnected = list.some(
            (p) =>
              p.userId !== myUserIdRef.current &&
              p.connected &&
              p.socketId === targetSocketId,
          );
          if (!stillConnected) return;
        }
        void initiateOfferFn(targetSocketId);
      }, REPAIR_DELAY_MS);
      repairTimersRef.current.set(targetSocketId, timer);
    },
    [],
  );

  const initiateOfferRef = useRef<(targetSocketId: string) => Promise<void>>(async () => {});

  const createPeerConnection = useCallback(
    (targetSocketId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(targetSocketId);
      if (existing) return existing;

      cancelRepairTimer(targetSocketId);

      const pc = new RTCPeerConnection(rtcConfig);
      const localStream = localStreamRefRef.current.current;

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
          const list = participantsRef.current;
          if (
            list?.some(
              (p) =>
                p.userId !== myUserIdRef.current &&
                p.connected &&
                p.socketId === targetSocketId,
            )
          ) {
            scheduleRepairFor(targetSocketId, initiateOfferRef.current);
          }
        }
      };

      peersRef.current.set(targetSocketId, pc);
      return pc;
    },
    [cancelRepairTimer, closePeer, scheduleRepairFor],
  );

  const initiateOffer = useCallback(
    async (targetSocketId: string) => {
      if (!socketRef.current || !roomIdRef.current) return;
      makingOfferRef.current.add(targetSocketId);
      try {
        const pc = createPeerConnection(targetSocketId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (socketRef.current && roomIdRef.current) {
          socketRef.current.emit('webrtc:offer', {
            roomId: roomIdRef.current,
            targetSocketId,
            description: offer,
          });
          cancelOfferTimer(targetSocketId);
          const timer = setTimeout(() => {
            offerTimersRef.current.delete(targetSocketId);
            if (!isLiveRef.current || !socketRef.current || !roomIdRef.current) return;
            if (
              peersRef.current.get(targetSocketId) === pc &&
              pc.signalingState === 'have-local-offer'
            ) {
              closePeer(targetSocketId);
              void initiateOfferRef.current(targetSocketId);
            }
          }, REPAIR_DELAY_MS);
          offerTimersRef.current.set(targetSocketId, timer);
        }
      } finally {
        makingOfferRef.current.delete(targetSocketId);
      }
    },
    [cancelOfferTimer, closePeer, createPeerConnection],
  );

  initiateOfferRef.current = initiateOffer;

  const rebuildForSnapshot = useCallback(
    async (targetSocketIds: string[]) => {
      teardownPeers();
      for (const sid of targetSocketIds) {
        await initiateOffer(sid);
      }
    },
    [initiateOffer, teardownPeers],
  );

  // Keep peers and 3 s repair timers aligned with connected other participants
  useEffect(() => {
    if (!participants) return;

    const activeSocketIds = new Set<string>();
    for (const p of participants) {
      if (p.userId === myUserId) continue;
      if (p.connected && p.socketId) {
        activeSocketIds.add(p.socketId);
      }
    }

    // Close peers for disconnected or departed participants
    for (const sid of [...peersRef.current.keys()]) {
      if (!activeSocketIds.has(sid)) {
        closePeer(sid);
        onPeerDisconnectedRef.current(sid);
      }
    }

    // Cancel repair timers for socketIds no longer active
    for (const sid of [...repairTimersRef.current.keys()]) {
      if (!activeSocketIds.has(sid)) {
        cancelRepairTimer(sid);
      }
    }

    // Schedule 3 s repair offer for connected participants without a peer
    for (const sid of activeSocketIds) {
      if (!peersRef.current.has(sid)) {
        scheduleRepairFor(sid, initiateOffer);
      }
    }
  }, [cancelRepairTimer, closePeer, initiateOffer, myUserId, participants, scheduleRepairFor]);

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
      const existing = peersRef.current.get(sourceSocketId);
      const offerCollision =
        makingOfferRef.current.has(sourceSocketId) ||
        (existing !== undefined && existing.signalingState !== 'stable');

      if (offerCollision) {
        const ownId = socket.id ?? '';
        // Smaller own socketId ignores the incoming offer; larger accepts it
        if (ownId && ownId < sourceSocketId) {
          return;
        }
      }

      closePeer(sourceSocketId);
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
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(description));
        } catch {
          // ignore stale answer
        }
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
      const pc = peersRef.current.get(sourceSocketId);
      if (pc && candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // drop candidate errors from an ignored offer
        }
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
  }, [closePeer, createPeerConnection, socket, teardownPeers]);

  return {
    peersRef,
    createPeerConnection,
    initiateOffer,
    rebuildForSnapshot,
    closePeer,
    teardownPeers,
  };
}
