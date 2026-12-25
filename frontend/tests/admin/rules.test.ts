import type { AdminReport, ErrorCode, RoomPreviewResponse } from '@nexus/contracts';
import { describe, expect, it } from 'vitest';
import {
  actionText,
  contentStateText,
  isLongText,
  kindText,
  personActions,
  reportActions,
  reportedText,
  roomHref,
  suspensionEnd,
  suspensionText,
  targetText,
  uniqueBy,
} from '../../src/features/admin/rules';
import { isLoggedVisit, mayAskForEntry } from '../../src/features/room/state/entry';
import { action, adminUser, person, report } from '../helpers/admin';

const closed = { ...report().room!, status: 'archived' };

describe('actions of a report', () => {
  const cases: [string, Partial<AdminReport>, string[]][] = [
    ['open, visible message', {}, ['resolve', 'dismiss', 'hide', 'suspend', 'look', 'closeRoom']],
    ['open, hidden question', { targetType: 'question', contentState: 'hidden' }, ['resolve', 'dismiss', 'restore', 'suspend', 'look', 'closeRoom']],
    ['open, deleted text', { contentState: 'gone' }, ['resolve', 'dismiss', 'suspend', 'look', 'closeRoom']],
    ['open, a person', { targetType: 'user', contentState: null, content: null }, ['resolve', 'dismiss', 'suspend', 'look', 'closeRoom']],
    ['resolved', { status: 'resolved' }, ['hide', 'suspend', 'look', 'closeRoom']],
    ['dismissed', { status: 'dismissed', contentState: 'hidden' }, ['restore', 'suspend', 'look', 'closeRoom']],
    ['anonymous question', { targetType: 'question', isAnonymous: true, reportedUser: null }, ['resolve', 'dismiss', 'hide', 'look', 'closeRoom']],
    ['anonymous even if a person came along', { isAnonymous: true }, ['resolve', 'dismiss', 'hide', 'look', 'closeRoom']],
    ['deleted account', { reportedUser: null }, ['resolve', 'dismiss', 'hide', 'look', 'closeRoom']],
    ['no room', { room: null }, ['resolve', 'dismiss', 'hide', 'suspend']],
    ['closed room', { room: closed }, ['resolve', 'dismiss', 'hide', 'suspend']],
  ];
  it.each(cases)('%s', (_name, overrides, expected) => {
    expect(reportActions(report(overrides))).toEqual(expected);
  });
});

describe('actions of a person', () => {
  it.each([
    ['a user', adminUser(2), ['suspend', 'grant']],
    ['a suspended user', adminUser(2, { suspension: { until: null } }), ['change', 'lift']],
    ['another admin', adminUser(2, { role: 'admin' }), ['revoke']],
    ['myself', adminUser(1, { role: 'admin' }), ['revoke']],
  ])('%s', (_name, user, expected) => {
    expect(personActions(user, 'user-1')).toEqual(expected);
  });

  it('never offers to suspend myself, whatever the list says', () => {
    expect(personActions(adminUser(1), 'user-1')).toEqual([]);
  });
});

describe('words', () => {
  it.each([
    ['message', 'Message'],
    ['question', 'Question'],
    ['user', 'Person'],
    ['post', 'Text'],
    ['toString', 'Text'],
  ])('kind %s', (type, text) => expect(kindText(type)).toBe(text));

  it('states of a text', () => {
    expect(contentStateText('visible')).toBe('Still visible');
    expect(contentStateText('hidden')).toBe('Hidden by an admin');
    expect(contentStateText('gone')).toBe('Deleted');
    expect(contentStateText(null)).toBeNull();
  });

  it('who was reported', () => {
    expect(reportedText(report())).toBe('Person 2');
    expect(reportedText(report({ reportedUser: null, isAnonymous: true }))).toBe(
      'Anonymous question. The person who asked is not shown, to admins either.',
    );
    expect(reportedText(report({ isAnonymous: true }))).toBe(
      'Anonymous question. The person who asked is not shown, to admins either.',
    );
    expect(reportedText(report({ reportedUser: null }))).toBe('Deleted account');
  });

  it.each([
    ['role.grant', 'Made an admin'],
    ['role.revoke', 'Took the admin role away'],
    ['report.resolve', 'Resolved a report'],
    ['report.dismiss', 'Dismissed a report'],
    ['content.hide', 'Hid a text'],
    ['content.restore', 'Restored a text'],
    ['room.close', 'Closed a room'],
    ['user.suspend', 'Suspended a person'],
    ['user.lift', 'Lifted a suspension'],
    ['room.enter', 'Looked into a room'],
    ['group.close', 'group.close'],
  ])('action %s', (name, text) => expect(actionText(name)).toBe(text));

  it('names the target of a log line', () => {
    expect(targetText(action({ targetType: 'user', targetUser: person(2) }))).toBe('Person 2 (@person2)');
    expect(targetText(action({ targetType: 'user' }))).toBe('Deleted account');
    expect(targetText(action())).toBe('Room 3f1c7a90');
    expect(targetText(action({ targetType: 'report' }))).toBe('Report 3f1c7a90');
    expect(targetText(action({ targetType: 'message' }))).toBe('Message 3f1c7a90');
    expect(targetText(action({ targetType: 'question', targetId: null }))).toBe('Question');
  });

  it('a suspension and its end', () => {
    expect(suspensionText({ until: null })).toBe('Suspended until an admin lifts it');
    expect(suspensionText({ until: '2026-12-26T12:00:00.000Z' })).toMatch(/^Suspended until 26 Dec 2026, \d\d:00$/);
    const now = Date.parse('2026-12-25T12:00:00.000Z');
    expect(suspensionEnd(1, now)).toBe('2026-12-26T12:00:00.000Z');
    expect(suspensionEnd(30, now)).toBe('2027-01-24T12:00:00.000Z');
    expect(suspensionEnd(null, now)).toBeNull();
  });

  it('a room address is encoded', () => {
    expect(roomHref('a b/c')).toBe('/rooms/a%20b%2Fc');
  });

  it('folds long texts only', () => {
    expect(isLongText('x'.repeat(400))).toBe(false);
    expect(isLongText('x'.repeat(401))).toBe(true);
    expect(isLongText('a\nb\nc\nd\ne\nf')).toBe(false);
    expect(isLongText('a\nb\nc\nd\ne\nf\ng')).toBe(true);
  });

  it('shows an id once', () => {
    expect(uniqueBy([{ id: 'a' }, { id: 'b' }, { id: 'a' }], (x) => x.id)).toEqual([{ id: 'a' }, { id: 'b' }]);
  });
});

describe('looking into a room', () => {
  const codes: (ErrorCode | null)[] = ['BANNED', 'INVITE_REQUIRED', 'INVITE_INVALID', 'ROOM_FULL', 'ROOM_CLOSED', 'ROOM_NOT_FOUND', null];
  const passCodes = new Set<ErrorCode | null>(['BANNED', 'INVITE_REQUIRED', 'INVITE_INVALID']);
  const preview = (silent: RoomPreviewResponse['silent'], join: RoomPreviewResponse['join']): RoomPreviewResponse => ({
    ok: true,
    roomId: 'room-1',
    silent,
    join,
    preview: null,
  });

  it.each(codes)('join %s with watching allowed', (code) => {
    const data = preview({ allowed: true, code: null }, { allowed: code === null, code });
    expect(isLoggedVisit('admin', data)).toBe(passCodes.has(code));
    expect(isLoggedVisit('user', data)).toBe(false);
    expect(isLoggedVisit(undefined, data)).toBe(false);
    expect(mayAskForEntry('admin', data)).toBe(false);
  });

  it.each(codes)('watching refused with %s', (code) => {
    const data = preview({ allowed: false, code }, { allowed: false, code });
    expect(mayAskForEntry('admin', data)).toBe(passCodes.has(code));
    expect(mayAskForEntry('user', data)).toBe(false);
    expect(isLoggedVisit('admin', data)).toBe(false);
  });

  it('knows nothing without a preview answer', () => {
    expect(isLoggedVisit('admin', undefined)).toBe(false);
    expect(mayAskForEntry('admin', undefined)).toBe(false);
  });
});
