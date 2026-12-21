import { expect, test } from 'vitest';
import { createUserService } from '../../src/services/userService.ts';
import { rows, fake } from './fakes.ts';
const totals = {
  rooms: () => rows({ count: '2' }),
  total: () => rows({ total_minutes: '30' }),
  stats: () => rows({ rooms_joined: '2', messages_sent: '0', achievement_count: '0' }),
};
const date = (i: number) => '2025-01-0' + i;
test('uses session durations and estimates focus if daily metrics are absent', async () => {
  const service = createUserService({
    repo: fake({
      ...totals,
      daily: () => rows<never>(),
      durations: () => rows({ date: date(2), minutes: '20' }, { date: date(1), minutes: '10' }),
    }),
  });
  expect(await service.getUserMetrics('u')).toEqual({
    ok: true,
    totalMinutes: 30,
    roomsJoined: 2,
    messagesSent: 0,
    currentStreak: 0,
    focusMinutes: 23,
    weeklyMinutes: [
      { date: date(1), minutes: 10 },
      { date: date(2), minutes: 20 },
    ],
  });
});
test('streak ends at first miss, focus still includes earlier rows', async () => {
  const daily = () =>
    rows(
      ...[4, 3, 2, 1].map((i) => ({
        date: date(i),
        minutes: i * 3,
        focus_minutes: i,
        rooms_joined: 1,
        streak_day_hit: i !== 2,
      })),
    );
  const service = createUserService({ repo: fake({ ...totals, daily }) });
  expect(await service.getUserMetrics('u')).toEqual({
    ok: true,
    totalMinutes: 30,
    roomsJoined: 2,
    messagesSent: 0,
    currentStreak: 2,
    focusMinutes: 10,
    weeklyMinutes: [1, 2, 3, 4].map((i) => ({ date: date(i), minutes: i * 3 })),
  });
});
