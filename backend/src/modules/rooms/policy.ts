import type { ErrorCode } from '@nexus/contracts';

export function isHost(room: { host_user_id: string } | undefined, userId: string) {
  return room?.host_user_id === userId;
}
export function isOpen(room: { status: string } | undefined) {
  return room?.status === 'active';
}

export type Access = 'viewer' | 'member' | 'host';

export function canEnter(
  room: { status: string; visibility: string; host_user_id: string; max_capacity: number } | undefined,
  { userId, memberStatus, inside, insideCount }: {
    userId: string;
    memberStatus: string | null | undefined;
    inside: boolean;
    insideCount: number;
  },
): ErrorCode | null {
  if (!room) return 'ROOM_NOT_FOUND';
  if (!isOpen(room)) return 'ROOM_CLOSED';
  if (memberStatus === 'banned') return 'BANNED';
  if (isHost(room, userId)) return null;
  if (room.visibility !== 'public' && memberStatus !== 'active') return 'INVITE_REQUIRED';
  if (!inside && insideCount >= room.max_capacity) return 'ROOM_FULL';
  return null;
}

export function canSend(level: Access, role: { isHost: boolean; isLurker: boolean }) {
  if (level === 'host' && !role.isHost) return 'NOT_HOST';
  if (level === 'member' && role.isLurker) return 'READ_ONLY';
  return null;
}
