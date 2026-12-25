import type { GroupRole } from '@nexus/contracts';

export type GroupCommand = 'read' | 'leave' | 'invite-link' | 'invite' | 'take-back' | 'remove' | 'set-role' | 'edit' | 'hand-over';
export const GROUP_SIZE = 12;

export function canInGroup(caller: GroupRole, command: GroupCommand, target?: GroupRole) {
  if (command === 'read' || command === 'leave') return null;
  if (command === 'invite-link' || command === 'invite' || command === 'take-back' || command === 'remove') {
    if (caller === 'member') return 'NOT_MODERATOR';
    // Moderators cannot remove each other, and nobody removes the owner.
    if (command === 'remove' && (target === 'owner' || (target === 'moderator' && caller !== 'owner'))) return 'INVALID_TARGET';
    return null;
  }
  if (caller !== 'owner') return 'NOT_OWNER';
  return command === 'set-role' && target === 'owner' ? 'INVALID_TARGET' : null;
}

export function canEnter({ isMember, isInvited, codeState, memberCount }:
  { isMember: boolean; isInvited: boolean; codeState: 'none' | 'valid' | 'invalid'; memberCount: number }) {
  if (isMember) return 'member';
  if (isInvited || codeState === 'valid') return memberCount >= GROUP_SIZE ? 'GROUP_FULL' : 'enter';
  return codeState === 'invalid' ? 'INVITE_INVALID' : 'GROUP_NOT_FOUND';
}

export function leaveResult({ isOwner, memberCount }: { isOwner: boolean; memberCount: number }) {
  if (memberCount <= 1) return 'delete';
  return isOwner ? 'OWNER_MUST_HAND_OVER' : 'leave';
}
