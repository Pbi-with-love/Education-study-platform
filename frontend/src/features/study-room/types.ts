import type {
  AiPrivateMessage,
  AiRoomMessage,
  AuthUser,
  ChatMessage,
  Participant,
  ParticipantStatus,
  PomodoroState,
  ReactionType,
  Room,
  RoomPhase,
  RoomQuestion,
} from '../../types/api';

export interface StudyRoomProps {
  currentUser: AuthUser | null;
  onRequireLogin?: () => void;
}

export interface RoomParticipant extends Participant {
  stream?: MediaStream | null;
}

export interface CreateRoomFormState {
  title: string;
  topic: string;
  description: string;
}

export interface ReactionItem {
  reaction: ReactionType;
  userId: string;
  username: string;
}

export type ReactionsMap = Record<string, ReactionItem[]>;

export interface QuizQuestion {
  q: string;
  options: string[];
}

export type MobileTab = 'people' | 'video' | 'chat';
export type CenterTab = 'video' | 'questions' | 'room-ai' | 'my-ai';

export interface RoomJoinedInitData {
  pomodoroState?: PomodoroState | null;
  questions?: RoomQuestion[];
}

export type {
  AiPrivateMessage,
  AiRoomMessage,
  AuthUser,
  ChatMessage,
  Participant,
  ParticipantStatus,
  PomodoroState,
  ReactionType,
  Room,
  RoomPhase,
  RoomQuestion,
};
