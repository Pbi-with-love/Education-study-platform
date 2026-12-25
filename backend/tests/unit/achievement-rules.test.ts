import { expect, test } from 'vitest';
import { longestStreak, reachedRules } from '../../src/modules/progress/policies/achievements.ts';

const zero = { rooms: 0, streak: 0, contributions: 0, focusMinutes: 0, goals: 0 };
for (const [code, field, target] of [
  ['first_room','rooms',1], ['five_rooms','rooms',5], ['ten_rooms','rooms',10],
  ['twenty_five_rooms','rooms',25], ['streak_3','streak',3], ['streak_7','streak',7],
  ['messages_50','contributions',50], ['focus_10_hours','focusMinutes',600],
  ['focus_50_hours','focusMinutes',3000], ['goal_sessions_10','goals',10],
] as const) {
  test.each([-1, 0, 1])(code + ' at target %i', delta => {
    const rules = reachedRules({ ...zero, [field]: target + delta }, new Set<string>());
    expect(rules.some(rule => rule.code === code)).toBe(delta >= 0);
  });
}

test('multiple rules together skip earned codes', () => {
  expect(reachedRules({ ...zero, rooms: 6, streak: 7 }, new Set(['first_room','streak_7']))
    .map(r => r.code).sort()).toEqual(['five_rooms','streak_3']);
});

test('longest streak survives a gap and a year boundary', () => {
  expect(longestStreak(['2026-01-03','2025-12-30','2026-01-01','2025-12-31'])).toBe(3);
  expect(longestStreak([])).toBe(0);
});
