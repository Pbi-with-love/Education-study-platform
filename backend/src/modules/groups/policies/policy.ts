import type { GroupRole } from '@nexus/contracts';

export type GroupCommand = 'read' | 'leave' | 'invite-link' | 'invite' | 'take-back' | 'remove' | 'set-role' | 'edit' | 'hand-over'
  | 'weekly-goal' | 'challenge';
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

const DAY = 24 * 60 * 60_000;
export const DAY_CAP_MINUTES = 240;

/** `asOf` is the end of the last block of 24 hours that has been over for a minute. */
export function challengeState({ startsAt, endsAt, stoppedAt }: { startsAt: Date; endsAt: Date; stoppedAt: Date | null },
  now: Date) {
  const at = (stoppedAt ?? now).getTime() - startsAt.getTime() - 60_000;
  const last = Math.round((endsAt.getTime() - startsAt.getTime()) / DAY);
  const days = Math.min(last, Math.max(0, Math.floor(at / DAY)));
  const state: 'running' | 'ended' | 'stopped' = stoppedAt ? 'stopped' : days === last ? 'ended' : 'running';
  return { state, asOf: new Date(startsAt.getTime() + days * DAY) };
}

export function countedMinutes(cycles: { startedAt: Date; endedAt: Date; seconds: number }[], startsAt: Date, until: Date) {
  const days = new Map<number, number>();
  for (const { startedAt, endedAt, seconds } of cycles) {
    if (startedAt < startsAt || endedAt > until) continue;
    const day = Math.ceil((endedAt.getTime() - startsAt.getTime()) / DAY) - 1;
    days.set(day, (days.get(day) ?? 0) + seconds);
  }
  return Math.round([...days.values()].reduce((sum, seconds) => sum + Math.min(seconds, DAY_CAP_MINUTES * 60), 0) / 60);
}
