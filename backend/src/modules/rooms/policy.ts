import type { ErrorCode } from '@nexus/contracts';

export function isHost(room: { host_user_id: string } | undefined, userId: string) {
  return room?.host_user_id === userId;
}
export function isOpen(room: { status: string } | undefined) {
  return room?.status === 'active';
}

export type Access = 'controller' | 'viewer' | 'member' | 'host';

export function canEnter(
  room: { status: string; visibility: string; host_user_id: string; max_capacity: number } | undefined,
  { userId, memberStatus, invite, inside, insideCount }: {
    userId: string;
    memberStatus: string | null | undefined;
    invite: 'none' | 'valid' | 'invalid';
    inside: boolean;
    insideCount: number;
  },
): ErrorCode | null {
  if (!room) return 'ROOM_NOT_FOUND';
  if (!isOpen(room)) return 'ROOM_CLOSED';
  if (memberStatus === 'banned') return 'BANNED';
  if (isHost(room, userId)) return null;
  if (room.visibility !== 'public' && memberStatus !== 'active') {
    if (invite === 'none') return 'INVITE_REQUIRED';
    if (invite === 'invalid') return 'INVITE_INVALID';
  }
  if (!inside && insideCount >= room.max_capacity) return 'ROOM_FULL';
  return null;
}

/** Reading the history: whoever may enter, full or not, and is an active member. */
export function canRead(
  room: Parameters<typeof canEnter>[0],
  { userId, memberStatus }: { userId: string; memberStatus: string | null | undefined },
): ErrorCode | null {
  const denial = canEnter(room, { userId, memberStatus, invite: 'none', inside: true, insideCount: 0 });
  return denial ?? (memberStatus === 'active' ? null : 'NOT_A_MEMBER');
}

export function canManage(
  room: { status: string; host_user_id: string } | undefined,
  caller: { userId: string; role?: string; memberStatus?: string },
  command: 'role' | 'kick' | 'ban' | 'unban' | 'access',
  target?: string,
) {
  if (!room) return 'ROOM_NOT_FOUND';
  if (!isOpen(room)) return 'ROOM_CLOSED';
  if (!isHost(room, caller.userId)) {
    if (command === 'role') return 'NOT_HOST';
    if (caller.role !== 'moderator' || caller.memberStatus !== 'active') return 'NOT_MODERATOR';
  }
  if (target === room.host_user_id || target === caller.userId) return 'INVALID_TARGET';
  return null;
}

export function canSend(level: Access, role: { isHost: boolean; isLurker: boolean; isController?: boolean }) {
  if (level === 'controller' && !role.isController) return 'NOT_CONTROLLER';
  if (level === 'host' && !role.isHost) return 'NOT_HOST';
  if (level === 'member' && role.isLurker) return 'READ_ONLY';
  return null;
}
