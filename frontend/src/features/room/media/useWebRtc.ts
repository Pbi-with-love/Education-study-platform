import { useCallback, useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { LiveParticipant } from '@nexus/contracts';
import type { TypedSocket } from '../../../lib/socket';
import { rtcConfig } from '../constants';

interface UseWebRtcOptions {
  socket: TypedSocket | null;
  roomId: string | null;
  localStreamRef: RefObject<MediaStream | null>;
  onRemoteStream: (socketId: string, stream: MediaStream) => void;
  onPeerDisconnected: (socketId: string) => void;
  participants?: LiveParticipant[];
  myUserId?: string | null;
  isLive?: boolean;
  isLurking?: boolean;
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
  isLurking = false,
}: UseWebRtcOptions) {
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const repairTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const offerTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const makingOfferRef = useRef<Set<string>>(new Set());
  const bufferedIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const userBySocketRef = useRef<Map<string, string>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());

  const socketRef = useRef(socket);
  const roomIdRef = useRef(roomId);
  const onRemoteStreamRef = useRef(onRemoteStream);
  const onPeerDisconnectedRef = useRef(onPeerDisconnected);
  const participantsRef = useRef(participants);
  const myUserIdRef = useRef(myUserId);
  const isLiveRef = useRef(isLive);
  const isLurkingRef = useRef(isLurking);

  socketRef.current = socket;
  roomIdRef.current = roomId;
  onRemoteStreamRef.current = onRemoteStream;
  onPeerDisconnectedRef.current = onPeerDisconnected;
  participantsRef.current = participants;
  myUserIdRef.current = myUserId;
  isLiveRef.current = isLive;
  isLurkingRef.current = isLurking;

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
      bufferedIceRef.current.delete(socketId);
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
    bufferedIceRef.current.clear();
    userBySocketRef.current.clear();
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
          remoteStreamsRef.current.set(targetSocketId, stream);
          return;
        }
        let remoteStream = remoteStreamsRef.current.get(targetSocketId);
        if (!remoteStream) {
          remoteStream = new MediaStream();
          remoteStreamsRef.current.set(targetSocketId, remoteStream);
        }
        remoteStream.addTrack(event.track);
        onRemoteStreamRef.current(targetSocketId, remoteStream);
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
    [cancelRepairTimer, closePeer, localStreamRef, scheduleRepairFor],
  );

  const initiateOffer = useCallback(
    async (targetSocketId: string) => {
      if (!socketRef.current || !roomIdRef.current) return;
      makingOfferRef.current.add(targetSocketId);
      try {
        const pc = createPeerConnection(targetSocketId);
        if (pc.getTransceivers().length === 0) {
          const direction = isLurkingRef.current ? 'recvonly' : 'sendrecv';
          pc.addTransceiver('audio', { direction });
          pc.addTransceiver('video', { direction });
        }
        const localStream = localStreamRef.current;
        if (localStream) {
          for (const track of localStream.getTracks()) {
            const transceiver = pc
              .getTransceivers()
              .find((item) => item.receiver.track.kind === track.kind);
            if (transceiver) {
              void transceiver.sender.replaceTrack(track);
            }
          }
        }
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

  const replaceLocalTrack = useCallback(
    (kind: 'audio' | 'video', track: MediaStreamTrack | null) => {
      peersRef.current.forEach((pc) => {
        const transceiver = pc
          .getTransceivers()
          .find((item) => item.receiver.track.kind === kind);
        if (transceiver) {
          void transceiver.sender.replaceTrack(track).catch(() => {});
        }
      });
    },
    [],
  );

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
    for (const participant of participants) {
      if (participant.socketId) {
        userBySocketRef.current.set(participant.socketId, participant.userId);
      }
    }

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
        const userId = userBySocketRef.current.get(sid);
        const userStillConnected =
          userId !== undefined &&
          participants.some((participant) => participant.userId === userId && participant.connected);
        if (userId !== undefined && !userStillConnected) {
          closePeer(sid);
          onPeerDisconnectedRef.current(sid);
        }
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
      for (const transceiver of pc.getTransceivers()) {
        transceiver.direction = isLurking
          ? 'recvonly'
          : 'sendrecv';
        if (transceiver.receiver.track.kind === 'audio' || transceiver.receiver.track.kind === 'video') {
          const localStream = localStreamRef.current;
          const track = transceiver.receiver.track.kind === 'audio'
            ? localStream?.getAudioTracks()[0] ?? null
            : localStream?.getVideoTracks()[0] ?? null;
          void transceiver.sender.replaceTrack(track).catch(() => {});
        }
      }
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
          const buffered = bufferedIceRef.current.get(sourceSocketId) ?? [];
          bufferedIceRef.current.delete(sourceSocketId);
          for (const candidate of buffered) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
              // ignore stale candidates
            }
          }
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
          const buffered = bufferedIceRef.current.get(sourceSocketId) ?? [];
          buffered.push(candidate);
          bufferedIceRef.current.set(sourceSocketId, buffered);
        }
      } else if (candidate) {
        const buffered = bufferedIceRef.current.get(sourceSocketId) ?? [];
        buffered.push(candidate);
        bufferedIceRef.current.set(sourceSocketId, buffered);
      }
    };

    socket.on('webrtc:offer', handleOffer);
    socket.on('webrtc:answer', handleAnswer);
    socket.on('webrtc:ice-candidate', handleIceCandidate);

    const handleParticipantUpdated = ({
      participant,
    }: {
      participant: LiveParticipant;
    }) => {
      if (participant.connected && participant.socketId) {
        userBySocketRef.current.set(participant.socketId, participant.userId);
        return;
      }
      for (const [socketId, userId] of userBySocketRef.current.entries()) {
        if (userId === participant.userId) closePeer(socketId);
      }
      for (const socketId of peersRef.current.keys()) {
        closePeer(socketId);
      }
    };

    const handleParticipantLeft = ({ userId }: { userId: string }) => {
      for (const [socketId, mappedUserId] of userBySocketRef.current.entries()) {
        if (mappedUserId === userId) closePeer(socketId);
      }
      for (const socketId of peersRef.current.keys()) {
        closePeer(socketId);
      }
    };

    socket.on('participant:updated', handleParticipantUpdated);
    socket.on('participant:left', handleParticipantLeft);

    return () => {
      socket.off('webrtc:offer', handleOffer);
      socket.off('webrtc:answer', handleAnswer);
      socket.off('webrtc:ice-candidate', handleIceCandidate);
      socket.off('participant:updated', handleParticipantUpdated);
      socket.off('participant:left', handleParticipantLeft);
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
    replaceLocalTrack,
  };
}
