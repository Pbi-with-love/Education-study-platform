import { expect, test } from 'vitest';
import { addDays } from '../helpers/clock.ts';

// currentStreak(hitDays, today) and fillDays(rows, today, days); every day is 'YYYY-MM-DD'.
const policy = () => import('../../src/modules/progress/policies/policy.ts');

test.each([
  ['today hit', ['2025-06-08', '2025-06-10', '2025-06-09'], '2025-06-10', 3],
  ['only yesterday hit', ['2025-06-08', '2025-06-09'], '2025-06-10', 2],
  ['a gap', ['2025-06-06', '2025-06-07', '2025-06-09', '2025-06-10'], '2025-06-10', 2],
  ['none', [], '2025-06-10', 0],
  ['last hit two days ago', ['2025-06-07', '2025-06-08'], '2025-06-10', 0],
  ['over a month end', ['2025-02-27', '2025-02-28', '2025-03-01'], '2025-03-01', 3],
])('streak: %s', async (_, hits, today, expected) => {
  expect((await policy()).currentStreak(hits, today)).toBe(expected);
});

test.each([1, 7, 90])('gap filling for %i days', async (days) => {
  const { fillDays } = await policy();
  const today = '2025-03-02';
  const result = fillDays(
    [{ date: today, minutes: 5 }, { date: '2025-02-27', minutes: 7 }, { date: '2024-01-01', minutes: 99 }],
    today, days,
  );
  const expected = Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1);
    return { date, minutes: date === today ? 5 : date === '2025-02-27' ? 7 : 0 };
  });
  expect(result).toEqual(expected);
});
