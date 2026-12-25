import { describe, expect, it } from 'vitest';
import type { GroupPreviewResponse, GroupRole } from '@nexus/contracts';
import {
  GROUP_SIZE,
  dialogAllowed,
  formatDay,
  groupScreen,
  groupTools,
  leaveResult,
  memberActions,
  streakText,
} from '../../src/features/groups';
import { makeGroup } from '../helpers/groups';

const roles: GroupRole[] = ['owner', 'moderator', 'member'];

describe('who may do what to whom', () => {
  it.each([
    ['owner', 'owner', []],
    ['owner', 'moderator', ['makeOwner', 'removeModerator', 'remove']],
    ['owner', 'member', ['makeOwner', 'makeModerator', 'remove']],
    ['moderator', 'owner', []],
    ['moderator', 'moderator', []],
    ['moderator', 'member', ['remove']],
    ['member', 'owner', []],
    ['member', 'moderator', []],
    ['member', 'member', []],
  ] as const)('%s on a %s', (mine, theirs, actions) => {
    expect(memberActions(mine, theirs, false)).toEqual(actions);
  });

  it.each(roles)('a %s gets nothing for themselves', (role) => {
    expect(memberActions(role, role, true)).toEqual([]);
  });

  it('gives group tools by role', () => {
    expect(groupTools('owner')).toEqual({ canEdit: true, canInvite: true });
    expect(groupTools('moderator')).toEqual({ canEdit: false, canInvite: true });
    expect(groupTools('member')).toEqual({ canEdit: false, canInvite: false });
  });
});

describe('what leaving does', () => {
  it.each([
    ['member', 5, 'leave'],
    ['moderator', 5, 'leave'],
    ['owner', 2, 'choose-owner'],
    ['owner', 1, 'delete'],
    ['member', 1, 'delete'],
  ] as const)('a %s of %i', (role, count, result) => {
    expect(leaveResult(role, count)).toBe(result);
  });
});

describe('streak words', () => {
  it.each([
    [0, false, 'No streak yet.', false],
    [0, true, 'No streak yet.', false],
    [1, true, '1 week in a row', false],
    [1, false, '1 week in a row', true],
    [3, true, '3 weeks in a row', false],
    [3, false, '3 weeks in a row', true],
  ])('%i weeks, this week %s', (weeks, thisWeek, text, stillOpen) => {
    expect(streakText({ weeks, thisWeek })).toEqual({ text, stillOpen });
  });
});

describe('is an open dialog still allowed', () => {
  const owner = makeGroup('owner');
  const moderator = makeGroup('moderator');
  const plain = makeGroup('member');

  it('follows the menu of the person', () => {
    expect(dialogAllowed({ kind: 'makeOwner', userId: 'user-3' }, owner, 'user-1')).toBe('yes');
    expect(dialogAllowed({ kind: 'makeModerator', userId: 'user-2' }, owner, 'user-1')).toBe('role');
    expect(dialogAllowed({ kind: 'remove', userId: 'user-3' }, moderator, 'user-1')).toBe('yes');
    expect(dialogAllowed({ kind: 'remove', userId: 'user-3' }, plain, 'user-1')).toBe('role');
    expect(dialogAllowed({ kind: 'remove', userId: 'gone' }, owner, 'user-1')).toBe('gone');
  });

  it('follows the group tools', () => {
    expect(dialogAllowed({ kind: 'edit' }, owner, 'user-1')).toBe('yes');
    expect(dialogAllowed({ kind: 'edit' }, moderator, 'user-1')).toBe('role');
    expect(dialogAllowed({ kind: 'invite' }, moderator, 'user-1')).toBe('yes');
    expect(dialogAllowed({ kind: 'invite' }, plain, 'user-1')).toBe('role');
    expect(dialogAllowed({ kind: 'withdrawLink' }, plain, 'user-1')).toBe('role');
  });

  it('always lets me think about leaving', () => {
    expect(dialogAllowed({ kind: 'leave' }, plain, 'user-1')).toBe('yes');
  });
});

describe('which screen /groups/:id shows', () => {
  const group = makeGroup('member');
  const preview: GroupPreviewResponse = {
    ok: true,
    group: { id: group.id, name: group.name, icon: group.icon, color: group.color, memberCount: 3, ownerName: 'Maya Chen' },
    isMember: false,
    isFull: false,
  };
  const failure = (status?: number, code?: string) =>
    Object.assign(new Error('x'), { status, code });
  const member = { kind: 'member', group } as const;
  const guest = { kind: 'guest', preview } as const;

  it.each([
    ['loading', undefined, null, false],
    ['refused', undefined, failure(404, 'GROUP_NOT_FOUND'), false],
    ['refused', undefined, failure(403, 'INVITE_INVALID'), false],
    ['refused', undefined, failure(400, 'INVALID_INPUT'), false],
    ['failed', undefined, failure(500, 'INTERNAL'), false],
    ['failed', undefined, failure(), false],
    ['page', member, null, true],
    ['page', member, failure(), true],
    ['gone', member, failure(404, 'GROUP_NOT_FOUND'), true],
    ['gone', guest, null, true],
    ['gone', undefined, failure(404, 'GROUP_NOT_FOUND'), true],
    ['join', guest, null, false],
    ['join', guest, failure(), false],
    ['refused', guest, failure(404, 'GROUP_NOT_FOUND'), false],
    ['refused', guest, failure(403, 'INVITE_INVALID'), false],
  ] as const)('%s', (screen, data, error, wasMember) => {
    expect(groupScreen({ data, error, wasMember })).toBe(screen);
  });
});

describe('small facts', () => {
  it('knows the size of a group and writes dates the short way', () => {
    expect(GROUP_SIZE).toBe(12);
    expect(formatDay('2026-12-18T12:00:00.000Z')).toBe('18 Dec 2026');
  });
});
