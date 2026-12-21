import { test, expect } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';
const date = (day: number) => '2025-01-0' + day;
test('weekly minutes fall back to participant durations', async () => {
  const account = await register();
  await createRoom(account);
  await db.query(
    "UPDATE session_participants SET joined_at='2025-01-02 12:00Z',left_at='2025-01-02 12:20Z' WHERE user_id=$1",
    [account.user.id],
  );
  const res = await api.get('/api/users/metrics').set(account.auth);
  expect(res.status, res.text).toBe(200);
  expect(res.body).toEqual({
    ok: true,
    weeklyMinutes: [{ date: date(2), minutes: 20 }],
    totalMinutes: 20,
    focusMinutes: 15,
    roomsJoined: 1,
    messagesSent: 0,
    currentStreak: 0,
  });
});
test('daily rows oldest first, summed focus and only consecutive latest hits', async () => {
  const { user, auth } = await register();
  await db.query(
    `INSERT INTO user_daily_metrics(user_id,metric_date,total_study_minutes,focus_minutes,streak_day_hit)
SELECT $1,DATE '2025-01-01'+i-1,i*10,i,i<>6 FROM generate_series(1,8) i`,
    [user.id],
  );
  const res = await api.get('/api/users/metrics').set(auth);
  expect(res.status, res.text).toBe(200);
  expect(res.body).toEqual({
    ok: true,
    weeklyMinutes: [2, 3, 4, 5, 6, 7, 8].map((i) => ({ date: date(i), minutes: i * 10 })),
    totalMinutes: 0,
    focusMinutes: 35,
    roomsJoined: 0,
    messagesSent: 0,
    currentStreak: 2,
  });
});
