import { describe, expect, it } from 'vitest';
import {
  canDelete,
  memberActions,
  myRole,
  reportReason,
  type Role,
} from '../../src/features/room/state/moderation';

describe('room moderation rights', () => {
  it('uses live participant role before hostUserId', () => {
    expect(myRole(
      [{ userId: 'old-host', role: 'member' }],
      'old-host',
      'old-host',
    )).toBe('member');
    expect(myRole([], 'viewer-host', 'viewer-host')).toBe('host');
    expect(myRole([], 'someone', 'viewer')).toBe('member');
  });

  it.each([
    ['host', 'member', ['promote', 'kick', 'ban', 'report']],
    ['host', 'moderator', ['demote', 'kick', 'ban', 'report']],
    ['moderator', 'member', ['kick', 'ban', 'report']],
    ['moderator', 'moderator', ['kick', 'ban', 'report']],
    ['member', 'member', ['report']],
    ['member', 'moderator', ['report']],
  ] as const)(
    'lists %s actions for a %s target',
    (role, targetRole, actions) => {
      expect(memberActions(
        { userId: 'me', role },
        { userId: 'target', role: targetRole },
      ).sort()).toEqual([...actions].sort());
    },
  );

  it('gives a watching host no member actions, while members have no menu for themselves', () => {
    expect(memberActions(
      { userId: 'host', role: 'host' },
      { userId: 'host', role: 'host' },
    )).toEqual([]);
    expect(memberActions(
      { userId: 'me', role: 'member' },
      { userId: 'me', role: 'member' },
    )).toEqual([]);
  });

  it('allows a moderator to report the host', () => {
    expect(memberActions(
      { userId: 'moderator', role: 'moderator' },
      { userId: 'host', role: 'host' },
    )).toEqual(['report']);
  });

  it('allows a viewer to report anyone else', () => {
    expect(memberActions(
      { userId: 'viewer', role: 'member' },
      { userId: 'host', role: 'host' },
    )).toEqual(['report']);
  });

  it('decides canDelete for all host, moderator, author and watching combinations', () => {
    for (const isAuthor of [false, true]) {
      for (const isHost of [false, true]) {
        for (const isModerator of [false, true]) {
          for (const isWatching of [false, true]) {
            expect(canDelete({ isAuthor, isHost, isModerator, isWatching })).toBe(
              !isWatching && (isAuthor || isHost || isModerator),
            );
          }
        }
      }
    }
  });

  it('formats report reasons at 499, 500 and 501 characters', () => {
    expect(reportReason('Harassment or hate', '')).toBe('Harassment or hate');
    expect(reportReason('Something else', '  bad behaviour  ').length).toBeLessThanOrEqual(500);
    expect(reportReason('Something else', 'x'.repeat(499)).length).toBe(500);
    expect(reportReason('Something else', 'x'.repeat(500)).length).toBe(500);
    expect(reportReason('Something else', 'x'.repeat(501)).length).toBe(500);
  });

  it('trims text and returns fixed choices alone', () => {
    expect(reportReason('Spam', '  details  ')).toBe('Spam: details');
    expect(reportReason('Inappropriate content', '')).toBe('Inappropriate content');
  });
});
