import type {
  AuthUser,
  ClientToServerEvents,
  LiveParticipant,
  ReactionType,
  SystemRole,
} from '@nexus/contracts';

export type StudyAvailability = 'focusing' | 'available' | 'need_help' | 'break' | 'away';

export interface StudyPresence {
  availability: StudyAvailability;
  activity?: string;
}

export type LiveParticipantWithPresence = LiveParticipant & {
  studyPresence?: StudyPresence;
};

export type RoomJoinInput = Parameters<ClientToServerEvents['room:join']>[0] & {
  studyPresence?: StudyPresence;
};

export type ParticipantStatusInput = Parameters<ClientToServerEvents['participant:status']>[0] & {
  studyPresence?: StudyPresence;
};

export interface StudyRoomProps {
  currentUser: (AuthUser & { role?: SystemRole }) | null;
  onRequireLogin?: () => void;
  isActive?: boolean;
  urlRoomId?: string | null;
  onRoomChange?: (roomId: string | null) => void;
  onBackToRooms?: () => void;
}

export interface RoomParticipant extends LiveParticipantWithPresence {
  stream?: MediaStream | null;
}

export interface ReactionItem {
  reaction: ReactionType;
  userId: string;
  username: string;
}

export type MobileTab = 'people' | 'video' | 'chat' | 'questions';
