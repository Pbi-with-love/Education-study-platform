import { expect, test } from 'vitest';
import * as policy from '../../src/modules/progress/policies/policy.ts';

// Read through the namespace so a missing rule shows as a failed assertion.
const weekStreak = (weeks: string[], thisWeek: string): unknown =>
  (policy as { weekStreak?: typeof weekStreak }).weekStreak?.(weeks, thisWeek);

test.each<[string, string[], string, number, boolean]>([
  ['none', [], '2026-03-09', 0, false],
  ['only this week', ['2026-03-09'], '2026-03-09', 1, true],
  ['only last week', ['2026-03-02'], '2026-03-09', 1, false],
  ['a gap', ['2026-02-16', '2026-03-02', '2026-03-09'], '2026-03-09', 2, true],
  ['too old', ['2026-02-23'], '2026-03-09', 0, false],
  ['over New Year', ['2025-12-22', '2025-12-29', '2026-01-05'], '2026-01-05', 3, true],
])('%s', (_, hits, now, weeks, thisWeek) => {
  expect(weekStreak(hits, now)).toEqual({ weeks, thisWeek });
});
