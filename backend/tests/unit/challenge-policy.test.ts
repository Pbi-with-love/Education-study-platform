import { expect, test } from 'vitest';
import { challengeState, countedMinutes } from '../../src/modules/groups/policies/policy.ts';

const HOUR = 3_600_000, DAY = 24 * HOUR, MIN = 60_000;
const start = new Date('2026-03-02T10:00:00Z');
const at = (ms: number) => new Date(start.getTime() + ms);
const running = { startsAt: start, endsAt: at(7 * DAY), stoppedAt: null as Date | null };

test.each<[string, number, 'running' | 'ended', number]>([
  ['at the start', 0, 'running', 0],
  ['at 24 h', DAY, 'running', 0],
  ['one second before 24 h and one minute', DAY + MIN - 1000, 'running', 0],
  ['at 24 h and one minute', DAY + MIN, 'running', DAY],
  ['at the end', 7 * DAY, 'running', 6 * DAY],
  ['one minute after the end', 7 * DAY + MIN, 'ended', 7 * DAY],
  ['long after', 30 * DAY, 'ended', 7 * DAY],
])('state and asOf %s', (_, now, state, asOf) => {
  expect(challengeState(running, at(now))).toEqual({ state, asOf: at(asOf) });
});

test('a stopped challenge stays as of the last day finished at the stop', () => {
  const stopped = { ...running, stoppedAt: at(2 * DAY + HOUR) };
  expect(challengeState(stopped, at(20 * DAY))).toEqual({ state: 'stopped', asOf: at(2 * DAY) });
});

// A cycle that ends `end` after the start and ran for `minutes`.
const cycle = (end: number, minutes: number) =>
  ({ startedAt: at(end - minutes * MIN), endedAt: at(end), seconds: minutes * 60 });
const counted = (cycles: ReturnType<typeof cycle>[], until = 7 * DAY) => countedMinutes(cycles, start, at(until));

test('the cap of 240 minutes a day', () => {
  expect(counted([cycle(20 * HOUR, 239)])).toBe(239);
  expect(counted([cycle(20 * HOUR, 240)])).toBe(240);
  expect(counted([cycle(10 * HOUR, 180), cycle(20 * HOUR, 61)])).toBe(240);
  // Each day has its own cap, and the day is the one the cycle ended in.
  expect(counted([cycle(20 * HOUR, 180), cycle(DAY, 180), cycle(DAY + 3 * HOUR, 180)])).toBe(240 + 180);
});

test('a cycle that began before the start or ended after `until` does not count', () => {
  expect(counted([cycle(10 * MIN, 25)])).toBe(0);
  expect(counted([cycle(25 * MIN, 25)])).toBe(25);
  expect(counted([cycle(DAY, 25)], DAY)).toBe(25);
  expect(counted([cycle(DAY + MIN, 25)], DAY)).toBe(0);
  expect(counted([cycle(7 * DAY + MIN, 25)])).toBe(0);
});

test('rounds once, on the total', () => {
  const short = (end: number) => ({ ...cycle(end, 1), seconds: 20 });
  expect(counted([short(HOUR), short(2 * HOUR), short(3 * HOUR)])).toBe(1);
  expect(counted([short(HOUR), short(DAY + HOUR), short(2 * DAY + HOUR)])).toBe(1);
});
