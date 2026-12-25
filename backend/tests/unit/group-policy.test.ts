import { expect, test } from 'vitest';
import { canEnter, canInGroup, leaveResult } from '../../src/modules/groups/policies/policy.ts';

const roles = ['owner', 'moderator', 'member'] as const;
type Outcome = null | 'NOT_OWNER' | 'NOT_MODERATOR' | 'INVALID_TARGET';
type Row = [owner: Outcome, moderator: Outcome, member: Outcome];
const everyone: Row = [null, null, null];
const staff: Row = [null, null, 'NOT_MODERATOR'];
const ownerOnly: Row = [null, 'NOT_OWNER', 'NOT_OWNER'];

test.each([
  ['read', undefined, everyone],
  ['leave', undefined, everyone],
  ['invite-link', undefined, staff],
  ['invite', undefined, staff],
  ['take-back', undefined, staff],
  ['remove', undefined, staff],
  ['remove', 'member', staff],
  ['remove', 'moderator', [null, 'INVALID_TARGET', 'NOT_MODERATOR']],
  ['remove', 'owner', ['INVALID_TARGET', 'INVALID_TARGET', 'NOT_MODERATOR']],
  ['set-role', undefined, ownerOnly],
  ['set-role', 'member', ownerOnly],
  ['set-role', 'moderator', ownerOnly],
  ['set-role', 'owner', ['INVALID_TARGET', 'NOT_OWNER', 'NOT_OWNER']],
  ['edit', undefined, ownerOnly],
  ['hand-over', undefined, ownerOnly],
  ['hand-over', 'member', ownerOnly],
  ['hand-over', 'moderator', ownerOnly],
  ['hand-over', 'owner', ownerOnly],
] as const)('%s on %s', (command, target, outcomes) => {
  expect(roles.map(role => canInGroup(role, command, target))).toEqual(outcomes);
});

const cases = [false, true].flatMap(isMember => [false, true].flatMap(isInvited =>
  (['none', 'valid', 'invalid'] as const).flatMap(codeState =>
    [11, 12].map(memberCount => ({ isMember, isInvited, codeState, memberCount })))));
test.each(cases)('canEnter %o', input => {
  const expected = input.isMember ? 'member'
    : input.isInvited || input.codeState === 'valid' ? (input.memberCount >= 12 ? 'GROUP_FULL' : 'enter')
      : input.codeState === 'invalid' ? 'INVITE_INVALID' : 'GROUP_NOT_FOUND';
  expect(canEnter(input)).toBe(expected);
});

test.each([
  [true, 1, 'delete'], [true, 2, 'OWNER_MUST_HAND_OVER'], [false, 1, 'delete'], [false, 2, 'leave'],
] as const)('leaveResult owner=%s members=%i', (isOwner, memberCount, expected) => {
  expect(leaveResult({ isOwner, memberCount })).toBe(expected);
});
