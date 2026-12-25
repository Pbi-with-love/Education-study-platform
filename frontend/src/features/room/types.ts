import type { AuthUser, LiveParticipant, ReactionType, SystemRole } from '@nexus/contracts';

export interface StudyRoomProps {
  currentUser: (AuthUser & { role?: SystemRole }) | null;
  onRequireLogin?: () => void;
  isActive?: boolean;
  urlRoomId?: string | null;
  onRoomChange?: (roomId: string | null) => void;
  onBackToRooms?: () => void;
}

export interface RoomParticipant extends LiveParticipant {
  stream?: MediaStream | null;
}

export interface ReactionItem {
  reaction: ReactionType;
  userId: string;
  username: string;
}

export type MobileTab = 'people' | 'video' | 'chat' | 'questions';
