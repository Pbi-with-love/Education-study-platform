import { expect, test } from 'vitest';
import { canDelete } from '../../src/modules/discussion/policies/policy.ts';
import { canReport, canListReports } from '../../src/modules/rooms/policies/policy.ts';

test('delete requires authorship or a moderation role', () => {
  for (const isAuthor of [false, true]) for (const isHost of [false, true]) for (const isModerator of [false, true])
    expect(canDelete({ isAuthor, isHost, isModerator })).toBe(isAuthor || isHost || isModerator);
});

test('reporting follows viewer entry or any membership, listing follows access', () => {
  const room = { status: 'active', visibility: 'private', host_user_id: 'h', max_capacity: 2 };
  const closed = { ...room, status: 'archived' };
  expect(canReport(undefined, 'u')).toBe('ROOM_NOT_FOUND');
  expect(canReport(room, 'u')).toBe('INVITE_REQUIRED');
  expect(canReport({ ...room, visibility: 'public' }, 'u')).toBeNull();
  expect(canReport(closed, 'u')).toBe('ROOM_CLOSED');
  for (const status of ['active', 'left', 'banned']) expect(canReport(closed, 'u', status)).toBeNull();
  expect(canListReports(room, { userId: 'h' })).toBeNull();
  expect(canListReports(closed, { userId: 'h' })).toBe('ROOM_CLOSED');
  for (const memberStatus of ['active', 'left', 'banned'])
    expect(canListReports(room, { userId: 'u', role: 'moderator', memberStatus }))
      .toBe(memberStatus === 'active' ? null : 'NOT_MODERATOR');
  expect(canListReports(room, { userId: 'u', role: 'member', memberStatus: 'active' })).toBe('NOT_MODERATOR');
});
