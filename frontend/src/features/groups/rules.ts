import type { Group, GroupRole } from '@nexus/contracts';
import type { GroupEntry } from '../../services/groupService';

export const GROUP_SIZE = 12;

export type MemberAction = 'makeOwner' | 'makeModerator' | 'removeModerator' | 'remove';

export function memberActions(mine: GroupRole, theirs: GroupRole, isMe: boolean): MemberAction[] {
  if (isMe || theirs === 'owner') return [];
  if (mine === 'owner') {
    return ['makeOwner', theirs === 'moderator' ? 'removeModerator' : 'makeModerator', 'remove'];
  }
  return mine === 'moderator' && theirs === 'member' ? ['remove'] : [];
}

export function groupTools(role: GroupRole) {
  return { canEdit: role === 'owner', canInvite: role !== 'member' };
}

export function myRole(group: Group, myUserId: string): GroupRole {
  return group.members.find((m) => m.userId === myUserId)?.role ?? 'member';
}

export type LeaveResult = 'leave' | 'choose-owner' | 'delete';

export function leaveResult(role: GroupRole, memberCount: number): LeaveResult {
  if (memberCount <= 1) return 'delete';
  return role === 'owner' ? 'choose-owner' : 'leave';
}

export function streakText({ weeks, thisWeek }: { weeks: number; thisWeek: boolean }) {
  if (weeks <= 0) return { text: 'No streak yet.', stillOpen: false };
  return { text: `${weeks} ${weeks === 1 ? 'week' : 'weeks'} in a row`, stillOpen: !thisWeek };
}

export type GroupDialog =
  | { kind: MemberAction; userId: string }
  | { kind: 'edit' }
  | { kind: 'invite' }
  | { kind: 'withdrawLink' }
  /** `variant`: the question it was opened with. */
  | { kind: 'leave'; variant?: LeaveResult };

/** `role`: my right is gone. `gone`: the person is. `changed`: leaving now means something else. */
export function dialogAllowed(
  dialog: GroupDialog,
  group: Group,
  myUserId: string,
): 'yes' | 'role' | 'gone' | 'changed' {
  const mine = myRole(group, myUserId);
  if (dialog.kind === 'leave') {
    const now = leaveResult(mine, group.members.length);
    return !dialog.variant || dialog.variant === now ? 'yes' : 'changed';
  }
  if (dialog.kind === 'edit') return groupTools(mine).canEdit ? 'yes' : 'role';
  if (dialog.kind === 'invite' || dialog.kind === 'withdrawLink') {
    return groupTools(mine).canInvite ? 'yes' : 'role';
  }
  const target = group.members.find((m) => m.userId === dialog.userId);
  if (!target) return 'gone';
  return memberActions(mine, target.role, target.userId === myUserId).includes(dialog.kind)
    ? 'yes'
    : 'role';
}

/** An answer that says "not for you": no group, a dead link or a malformed id. */
function isRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const status = 'status' in error ? error.status : undefined;
  const code = 'code' in error ? error.code : undefined;
  return status === 404 || status === 400 || code === 'INVITE_INVALID';
}

export type GroupScreen = 'loading' | 'refused' | 'failed' | 'page' | 'gone' | 'join';

export function groupScreen({
  data,
  error,
  wasMember,
}: {
  data: GroupEntry | undefined;
  error: unknown;
  wasMember: boolean;
}): GroupScreen {
  const refused = Boolean(error) && isRefusal(error);
  if (wasMember && (refused || data?.kind === 'guest')) return 'gone';
  if (data?.kind === 'member') return 'page';
  if (refused) return 'refused';
  if (data) return 'join';
  return error ? 'failed' : 'loading';
}

export function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
