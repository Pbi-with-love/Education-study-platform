import { expect, test } from 'vitest';
import { controllerOf } from '../../src/modules/sessions/policies/policy.ts';

const first = { userId: 'b', role: 'member', joinedAt: 1 } as const;
const second = { userId: 'a', role: 'member', joinedAt: 2 } as const;
const mod = { userId: 'c', role: 'moderator', joinedAt: 3 } as const;

test.each([
  ['host visible', true, 0, [first], 'h'],
  ['host lurking without a stay', true, null, [mod], 'h'],
  ['away 119 seconds', false, 119000, [mod], 'h'],
  ['away 120 seconds', false, 120000, [mod], 'c'],
  ['never there', false, null, [second], 'a'],
  ['earliest moderator', false, null, [first, { ...mod, userId: 'd', joinedAt: 4 }, mod], 'c'],
  ['earliest member', false, null, [second, first], 'b'],
  ['equal times', false, null, [first, { ...second, joinedAt: 1 }], 'a'],
  ['nobody', false, null, [], null],
] as const)('%s', (_, present, awayMs, connected, expected) => {
  expect(controllerOf('h', present, awayMs, connected)).toBe(expected);
});
