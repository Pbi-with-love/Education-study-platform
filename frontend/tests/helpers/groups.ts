import type { Group, GroupRole } from '@nexus/contracts';
import { fixtureOtherUser, fixtureUser } from './fixtures';

export const GROUP_ID = '11111111-1111-4111-8111-111111111111';

export const me = {
  userId: fixtureUser.id,
  username: fixtureUser.username,
  displayName: fixtureUser.displayName,
  avatarUrl: fixtureUser.avatarUrl,
};
export const maya = {
  userId: fixtureOtherUser.id,
  username: fixtureOtherUser.username,
  displayName: fixtureOtherUser.displayName,
  avatarUrl: fixtureOtherUser.avatarUrl,
};
export const sam = { userId: 'user-3', username: 'samlee', displayName: 'Sam Lee', avatarUrl: null };

export type Member = Group['members'][number];

export function member(
  person: typeof sam | typeof me,
  role: GroupRole,
  joinedAt = '2026-12-01T10:00:00.000Z',
): Member {
  return { ...person, role, joinedAt };
}

/** A group of three; `myRole` decides who the owner is. */
export function makeGroup(myRole: GroupRole = 'owner', overrides: Partial<Group> = {}): Group {
  const owner = myRole === 'owner' ? me : maya;
  const members: Member[] =
    myRole === 'owner'
      ? [member(me, 'owner'), member(maya, 'moderator'), member(sam, 'member')]
      : [member(maya, 'owner'), member(me, myRole), member(sam, 'member')];
  return {
    id: GROUP_ID,
    name: 'DSA Club',
    icon: 'rocket',
    color: 'green',
    timeZone: 'Asia/Ho_Chi_Minh',
    ownerUserId: owner.userId,
    maxMembers: 12,
    members,
    inviteLink: null,
    invitations: [],
    ...overrides,
  };
}
