import type { Socket } from 'socket.io-client';
import type {
  AiPrivateMessage,
  AiRoomMessage,
  ChatMessage,
  Participant,
  ParticipantStatus,
  PomodoroCycleType,
  PomodoroState,
  ReactionType,
  RoomPhase,
  RoomQuestion,
} from './api';

export interface ServerToClientEvents {
  'room:joined': (payload: {
    roomId: string;
    sessionId: string;
    participants: Participant[];
    selfSocketId: string;
    phase: RoomPhase;
    pomodoroState: PomodoroState | null;
    questions: RoomQuestion[];
    isLurker: boolean;
  }) => void;
  'room:user-joined': (payload: { roomId: string; participant: Participant }) => void;
  'room:presence': (payload: { roomId: string; participants: Participant[] }) => void;
  'room:user-left': (payload: { roomId: string; socketId: string }) => void;
  'room:phase:changed': (payload: { roomId: string; phase: RoomPhase }) => void;
  'participant:status': (payload: {
    roomId: string;
    socketId: string;
    userId: string;
    status: ParticipantStatus;
  }) => void;
  'participant:media': (payload: { roomId: string; participant: Participant }) => void;
  'participant:screen-share': (payload: { roomId: string; participant: Participant }) => void;
  'chat:new': (payload: ChatMessage) => void;
  'reaction:new': (payload: {
    roomId: string;
    messageId: string;
    reaction: ReactionType;
    userId: string;
    username: string;
  }) => void;
  'reaction:removed': (payload: {
    roomId: string;
    messageId: string;
    reaction: ReactionType;
    userId: string;
  }) => void;
  'question:new': (payload: RoomQuestion) => void;
  'question:upvoted': (payload: {
    roomId: string;
    questionId: string;
    voteCount: number;
  }) => void;
  'ai:room:new': (payload: AiRoomMessage) => void;
  'ai:private:new': (payload: AiPrivateMessage) => void;
  'pomodoro:sync': (payload: PomodoroState) => void;
  'pomodoro:ended': (payload: { roomId: string; cycleType?: PomodoroCycleType }) => void;
  'room:closed': (payload: {
    roomId: string;
    closedByUserId: string;
    message: string;
  }) => void;
  'room:close:error': (payload: { roomId: string; message: string }) => void;
  'webrtc:offer': (payload: {
    roomId: string;
    sourceSocketId: string;
    description: RTCSessionDescriptionInit;
  }) => void;
  'webrtc:answer': (payload: {
    roomId: string;
    sourceSocketId: string;
    description: RTCSessionDescriptionInit;
  }) => void;
  'screen-share:offer': (payload: {
    roomId: string;
    sourceSocketId: string;
    description: RTCSessionDescriptionInit;
  }) => void;
  'screen-share:answer': (payload: {
    roomId: string;
    sourceSocketId: string;
    description: RTCSessionDescriptionInit;
  }) => void;
  'webrtc:ice-candidate': (payload: {
    roomId: string;
    sourceSocketId: string;
    candidate: RTCIceCandidateInit;
  }) => void;
  'screen-share:ice-candidate': (payload: {
    roomId: string;
    sourceSocketId: string;
    candidate: RTCIceCandidateInit;
  }) => void;
}

export interface ClientToServerEvents {
  'room:join': (payload: {
    roomId: string;
    sessionId: string;
    mediaState?: {
      isMicOn: boolean;
      isCameraOn: boolean;
      isScreenSharing: boolean;
    };
    lurk?: boolean;
  }) => void;
  'room:leave': (payload: { roomId: string; sessionId?: string | null }) => void;
  'room:phase:set': (payload: { roomId: string; phase: RoomPhase }) => void;
  'participant:status': (payload: { roomId: string; status: ParticipantStatus }) => void;
  'participant:media': (payload: {
    roomId: string;
    isMicOn: boolean;
    isCameraOn: boolean;
  }) => void;
  'participant:screen-share': (payload: {
    roomId: string;
    isScreenSharing: boolean;
  }) => void;
  'chat:send': (payload: { roomId: string; sessionId: string; body: string }) => void;
  'reaction:send': (payload: {
    roomId: string;
    messageId: string;
    reaction: ReactionType;
  }) => void;
  'reaction:remove': (payload: {
    roomId: string;
    messageId: string;
    reaction: ReactionType;
  }) => void;
  'question:ask': (payload: {
    roomId: string;
    body: string;
    isAnonymous: boolean;
  }) => void;
  'question:upvote': (payload: { roomId: string; questionId: string }) => void;
  'ai:room:ask': (payload: { roomId: string; sessionId: string; body: string }) => void;
  'ai:private:ask': (payload: { body: string }) => void;
  'pomodoro:start': (payload: {
    roomId: string;
    sessionId?: string | null;
    cycleType?: PomodoroCycleType;
    durationMinutes?: number;
  }) => void;
  'pomodoro:pause': (payload: { roomId: string }) => void;
  'pomodoro:resume': (payload: { roomId: string }) => void;
  'pomodoro:cancel': (payload: { roomId: string }) => void;
  'webrtc:offer': (payload: {
    targetSocketId: string;
    roomId: string;
    description: RTCSessionDescriptionInit;
  }) => void;
  'webrtc:answer': (payload: {
    targetSocketId: string;
    roomId: string;
    description: RTCSessionDescriptionInit;
  }) => void;
  'screen-share:offer': (payload: {
    targetSocketId: string;
    roomId: string;
    description: RTCSessionDescriptionInit;
  }) => void;
  'screen-share:answer': (payload: {
    targetSocketId: string;
    roomId: string;
    description: RTCSessionDescriptionInit;
  }) => void;
  'webrtc:ice-candidate': (payload: {
    targetSocketId: string;
    roomId: string;
    candidate: RTCIceCandidateInit | RTCIceCandidate;
  }) => void;
  'screen-share:ice-candidate': (payload: {
    targetSocketId: string;
    roomId: string;
    candidate: RTCIceCandidateInit | RTCIceCandidate;
  }) => void;
  'room:close': (payload: { roomId: string }) => void;
}

export type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
