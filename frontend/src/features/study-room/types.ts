import type {
  AuthUser,
  ChatMessage,
  Participant,
  ParticipantStatus,
  PomodoroState,
  ReactionType,
  Room,
  RoomPhase,
} from '@nexus/contracts';

export interface StudyRoomProps {
  currentUser: AuthUser | null;
  onRequireLogin?: () => void;
  isActive?: boolean;
  urlRoomId?: string | null;
  onRoomChange?: (roomId: string | null) => void;
  onBackToRooms?: () => void;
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

export interface RoomJoinedInitData {
  pomodoroState?: PomodoroState | null;
}

export type {
  AuthUser,
  ChatMessage,
  Participant,
  ParticipantStatus,
  PomodoroState,
  ReactionType,
  Room,
  RoomPhase,
};
