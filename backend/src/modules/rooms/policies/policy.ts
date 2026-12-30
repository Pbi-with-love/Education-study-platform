import type { ErrorCode } from '@nexus/contracts';

export function isHost(room: { host_user_id: string } | undefined, userId: string) {
  return room?.host_user_id === userId;
}
export function isOpen(room: { status: string } | undefined) {
  return room?.status === 'active';
}

export type Access = 'controller' | 'viewer' | 'member' | 'host';

export function canEnter(
  room: { status: string; visibility: string; host_user_id: string; max_capacity: number; preview_enabled?: boolean } | undefined,
  { userId, memberStatus, isGroupMember, invite, inside, insideCount, silent, hasPass }: {
    userId: string;
    isGroupMember: boolean;
    memberStatus: string | null | undefined;
    invite: 'none' | 'valid' | 'invalid';
    silent: boolean;
    hasPass?: boolean;
    inside: boolean;
    insideCount: number;
  },
): ErrorCode | null {
  if (!room) return 'ROOM_NOT_FOUND';
  if (!isOpen(room)) return 'ROOM_CLOSED';
  if (silent && hasPass) return null;
  if (memberStatus === 'banned') return 'BANNED';
  if (silent && room.preview_enabled === false) return 'INVALID_STATE';
  if (isHost(room, userId)) return null;
  if (room.visibility !== 'public' && memberStatus !== 'active' && !isGroupMember) {
    if (invite === 'none') return 'INVITE_REQUIRED';
    if (invite === 'invalid') return 'INVITE_INVALID';
  }
  if (!silent && !inside && insideCount >= room.max_capacity) return 'ROOM_FULL';
  return null;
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

export function canReport(room: Parameters<typeof canEnter>[0], userId: string, memberStatus?: string,
  isGroupMember = false, watching = false) {
  if (room && (memberStatus || (watching && isOpen(room)))) return null;
  return canEnter(room, { userId, memberStatus, isGroupMember, invite: 'none', silent: true, inside: false, insideCount: 0 });
}

export function canListReports(room: Parameters<typeof canManage>[0], caller: Parameters<typeof canManage>[1]) {
  return canManage(room, caller, 'access');
}
