import type { GroupChallenge } from '@nexus/contracts';
import { expect, it } from 'vitest';
import { outcomeText, parseGoal, showTotals } from '../../src/features/groups/challenge';

const start = '2026-12-21T18:30:00Z';
const challenge: GroupChallenge = {
  startsAt: start, endsAt: '2026-12-28T18:30:00Z', asOf: start,
  state: 'running', ourMinutesNow: 245, outcome: null,
  us: { minutes: 0 }, them: { name: 'Other group', icon: 'book', color: 'blue', minutes: 0 },
};

it.each([
  ['29', undefined], ['30', 30], ['2400', 2400], ['2401', undefined], ['', undefined], ['30.5', undefined],
])('validates goal minutes %s', (value, minutes) => expect(parseGoal(value)).toBe(minutes));

it('keeps totals private for an unfinished first day', () => {
  expect(showTotals(challenge)).toBe(false);
  expect(showTotals({ ...challenge, state: 'stopped' })).toBe(false);
  expect(showTotals({ ...challenge, state: 'ended' })).toBe(true);
  expect(showTotals({ ...challenge, asOf: '2026-12-22T18:30:00Z' })).toBe(true);
});

it.each([
  ['won', 30, 20, 'Your group had more timer time together in these 7 days.'],
  ['lost', 30, 40, 'Other group had more timer time together in these 7 days. Your group studied together for 30 min.'],
  ['lost', 0, 40, 'Other group had more timer time together in these 7 days.'],
  ['tie', 30, 30, 'Both groups had the same timer time together.'],
  ['tie', 0, 0, 'Neither group completed a timer together in these 7 days.'],
] as const)('reports %s using the server totals', (outcome, ours, theirs, expected) => {
  expect(outcomeText({
    ...challenge, state: 'ended', outcome, us: { minutes: ours },
    them: { ...challenge.them, minutes: theirs },
  })).toBe(expected);
});
