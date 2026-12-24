export function isHost(room: { host_user_id: string } | undefined, userId: string) {
  return room?.host_user_id === userId;
}
export function isOpen(room: { status: string } | undefined) {
  return room?.status === 'active';
}

export type Access = 'viewer' | 'member' | 'host';

export function canJoin(status: string | undefined, memberStatus: string | null | undefined) {
  if (!status) return 'ROOM_NOT_FOUND';
  if (!isOpen({ status })) return 'ROOM_CLOSED';
  return memberStatus === 'active' ? null : 'NOT_A_MEMBER';
}

export function canSend(level: Access, role: { isHost: boolean; isLurker: boolean }) {
  if (level === 'host' && !role.isHost) return 'NOT_HOST';
  if (level === 'member' && role.isLurker) return 'READ_ONLY';
  return null;
}
