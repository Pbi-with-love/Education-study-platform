import { describe, expect, it } from 'vitest';
import { errorText, type ErrorTexts } from '../../src/lib/errors';

describe('errorText', () => {
  it.each([
    ['BANNED', 'You are banned from this room.'],
    ['INVITE_REQUIRED', 'This room is private. You need an invite link.'],
    ['INVITE_INVALID', 'This invite link no longer works. Ask the host for a new one.'],
    ['ROOM_FULL', 'This room is full right now.'],
    ['ROOM_CLOSED', 'This room is closed.'],
    ['ROOM_NOT_FOUND', 'We could not find this room.'],
    ['NOT_HOST', 'Only the host can do this.'],
    ['NOT_MODERATOR', 'Only the host and moderators can do this.'],
    ['NOT_CONTROLLER', 'Someone else controls the room right now.'],
    ['NOT_ADMIN', 'Only admins can do this.'],
    ['REPORT_NOT_FOUND', 'This report is no longer there.'],
    ['REPORT_HANDLED', 'Another admin has already handled this report.'],
    ['SUSPENDED', 'This account is suspended.'],
    ['INVALID_TARGET', 'You cannot do this to the host or to yourself.'],
    ['MEMBER_NOT_FOUND', 'This person is no longer in the room.'],
    ['INVITE_NOT_FOUND', 'This invite link does not exist any more.'],
    ['NOT_A_MEMBER', 'You are not in this room any more. Join it again.'],
    ['NOT_IN_ROOM', 'You are not in this room any more. Join it again.'],
    ['READ_ONLY', 'You are only watching. Join the room to take part.'],
    ['CHAT_LOCKED', 'Chat is closed in the Problem phase. It opens in the next phase or in a break.'],
    ['NOT_YOUR_MESSAGE', 'You cannot delete this.'],
    ['NOT_YOUR_QUESTION', 'You cannot delete this.'],
    ['RATE_LIMITED', 'Too many tries. Wait a moment and try again.'],
    ['UNAUTHENTICATED', 'Please log in again.'],
    ['GROUP_NOT_FOUND', 'This group does not exist, or you are not in it.'],
    ['NOT_OWNER', 'Only the owner can do this.'],
    ['GROUP_FULL', 'This group is full (12 people).'],
    ['ALREADY_MEMBER', 'This person is already in the group.'],
    ['OWNER_MUST_HAND_OVER', 'Choose a new owner first.'],
    ['INTERNAL', 'Something went wrong on our side. Please try again.'],
  ])('uses the general text for %s', (code, expected) => {
    expect(errorText({ code, message: 'Raw server text' })).toBe(expected);
  });

  it('uses an override before the general text', () => {
    const overrides: ErrorTexts = { ROOM_FULL: 'This room is full. You can still watch silently.' };
    expect(errorText({ code: 'ROOM_FULL', message: 'Raw text' }, overrides)).toBe(
      'This room is full. You can still watch silently.',
    );
  });

  it('ignores an empty override', () => {
    expect(errorText({ code: 'ROOM_FULL', message: 'Raw text' }, { ROOM_FULL: '' })).toBe(
      'This room is full right now.',
    );
  });

  it('uses the server message for an unknown code', () => {
    expect(errorText({ code: 'NEW_CODE', message: 'The exact server explanation.' })).toBe(
      'The exact server explanation.',
    );
  });

  it('uses INVALID_INPUT server text', () => {
    expect(errorText({ code: 'INVALID_INPUT', message: 'Title is required.' })).toBe(
      'Title is required.',
    );
  });

  it('falls back to no-code and status rules', () => {
    expect(errorText({ code: 'NEW_CODE', message: 'Bad value' })).toBe('Bad value');
    expect(errorText({ status: 500, message: 'Server details' })).toBe(
      'Server details',
    );
    expect(errorText({ message: 'A programming detail' })).toBe(
      'Something went wrong. Please try again.',
    );
  });

  it('does not read inherited code properties', () => {
    const inherited = Object.create({ code: 'BANNED' }) as object;
    expect(errorText(inherited)).toBe('Something went wrong. Please try again.');
  });

  it('does not special-case the toString code', () => {
    expect(errorText({ code: 'toString', message: 'Safe server text' })).toBe(
      'Safe server text',
    );
  });

  it('returns a safe fallback for TypeError, null and unknown values', () => {
    expect(errorText(new TypeError('Failed to fetch'))).toBe(
      'Something went wrong. Please try again.',
    );
    expect(errorText(null)).toBe('Something went wrong. Please try again.');
    expect(errorText('oops')).toBe('Something went wrong. Please try again.');
  });

  it('maps WRONG_PASSWORD and LAST_ADMIN (and accepts LAST_ADMIN override)', () => {
    expect(errorText({ code: 'WRONG_PASSWORD', message: 'raw' })).toBe(
      'The password is not correct.',
    );
    expect(errorText({ code: 'LAST_ADMIN', message: 'raw' })).toBe(
      'You are the only admin. Make someone else an admin first.',
    );
    expect(errorText({ code: 'LAST_ADMIN', message: 'raw' }, { LAST_ADMIN: 'Custom admin text' })).toBe(
      'Custom admin text',
    );
  });

  it('appends Error code: <requestId> only for INTERNAL', () => {
    expect(errorText({ code: 'INTERNAL', requestId: 'req-99', message: 'raw' })).toBe(
      'Something went wrong on our side. Please try again. Error code: req-99',
    );
    expect(errorText({ code: 'ROOM_FULL', requestId: 'req-99', message: 'raw' })).toBe(
      'This room is full right now.',
    );
    expect(errorText({ code: 'WRONG_PASSWORD', requestId: 'req-99', message: 'raw' })).toBe(
      'The password is not correct.',
    );
  });
});
