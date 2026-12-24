export type Role = 'host' | 'moderator' | 'member';

type ParticipantRole = {
  userId: string;
  role: Role;
};

export type MemberAction = 'promote' | 'demote' | 'kick' | 'ban' | 'report';
export type ContentAction = 'delete' | 'report';

export function myRole(
  participants: readonly ParticipantRole[],
  hostUserId: string | null,
  myUserId: string,
): Role {
  const mine = participants.find((participant) => participant.userId === myUserId);
  if (mine) return mine.role;
  if (hostUserId === myUserId) return 'host';
  return 'member';
}

export function memberActions(
  me: ParticipantRole,
  target: ParticipantRole,
): MemberAction[] {
  if (me.userId === target.userId) return [];

  if (me.role === 'host') {
    if (target.role === 'host') return ['report'];
    if (target.role === 'moderator') {
      return ['demote', 'kick', 'ban', 'report'];
    }
    return ['promote', 'kick', 'ban', 'report'];
  }

  if (me.role === 'moderator') {
    if (target.role === 'host') return ['report'];
    return ['kick', 'ban', 'report'];
  }

  return ['report'];
}

export function canDelete({
  isAuthor,
  isHost,
  isModerator,
  isWatching,
}: {
  isAuthor: boolean;
  isHost: boolean;
  isModerator: boolean;
  isWatching: boolean;
}): boolean {
  return !isWatching && (isAuthor || isHost || isModerator);
}

export function contentActions({
  isAuthor,
  role,
  isWatching,
}: {
  isAuthor: boolean;
  role: Role;
  isWatching: boolean;
}): ContentAction[] {
  if (isWatching) return isAuthor ? [] : ['report'];
  if (isAuthor) return ['delete'];
  if (role === 'host' || role === 'moderator') return ['delete', 'report'];
  return ['report'];
}

export function reportReason(choice: string, text: string): string {
  const trimmed = text.trim();
  const result = trimmed ? `${choice}: ${trimmed}` : choice;
  return result.length <= 500 ? result : result.slice(0, 500);
}
