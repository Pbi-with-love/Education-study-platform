import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { addDays, dayIn, noonZone } from '../../helpers/clock.ts';

type Account = Awaited<ReturnType<typeof register>>;
const metrics = async (who: Account, query = '') =>
  (await api.get('/api/users/metrics' + query).set(who.auth).expect(200)).body;
const setZone = (who: Account, zone: string) =>
  db.query('UPDATE user_profiles SET timezone=$2 WHERE user_id=$1', [who.user.id, zone]);
const stored = (who: Account, date: string, minutes: number, hit = false) => db.query(
  'INSERT INTO user_daily_metrics(user_id,metric_date,total_study_minutes,streak_day_hit) VALUES ($1,$2,$3,$4)',
  [who.user.id, date, minutes, hit]);
const empty = (today: string, days: number) =>
  Array.from({ length: days }, (_, i) => ({ date: addDays(today, i - days + 1), minutes: 0 }));
// An account in the noon zone with its own open stay, moved relative to now.
async function inside(joinedAgo: number, seenAgo: number) {
  const zone = noonZone();
  const who = await register();
  await setZone(who, zone);
  const room = await createRoom(who);
  await db.query(
    `UPDATE session_participants SET joined_at=clock_timestamp()-$2*interval '1 minute',
       last_seen_at=clock_timestamp()-$3*interval '1 minute' WHERE session_id=$1`,
    [room.activeSessionId, joinedAgo, seenAgo]);
  return { who, room, today: dayIn(zone) };
}

test('zeros for a new user, with 7 days up to today in UTC', async () => {
  const who = await register();
  const before = dayIn('UTC');
  const body = await metrics(who);
  const today = body.weeklyMinutes.at(-1).date;
  expect([before, dayIn('UTC')]).toContain(today);
  expect(body).toEqual({
    ok: true, weeklyMinutes: empty(today, 7), totalMinutes: 0, focusMinutes: 0,
    roomsJoined: 0, currentStreak: 0, messagesSent: 0,
  });
});

test.each([1, 7, 30, 90])('days=%i gives that many entries', async (days) => {
  const who = await register();
  const zone = noonZone();
  await setZone(who, zone);
  expect((await metrics(who, '?days=' + days)).weeklyMinutes).toEqual(empty(dayIn(zone), days));
});

test.each(['0', '91', '-1', '1.5', 'abc', '', '7&days=8'])('days=%s is INVALID_INPUT', async (value) => {
  const who = await register();
  const res = await api.get('/api/users/metrics?days=' + value).set(who.auth);
  expect(res.status, res.text).toBe(400);
  expect(res.body).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
});

test.each(['Pacific/Kiritimati', 'Etc/GMT+12'])('today is the date in %s', async (zone) => {
  const who = await register();
  await setZone(who, zone);
  const before = dayIn(zone);
  const [entry] = (await metrics(who, '?days=1')).weeklyMinutes;
  expect([before, dayIn(zone)]).toContain(entry.date);
});

test('stored days are placed by date, and totals come from the source tables', async () => {
  const who = await register();
  const zone = noonZone();
  await setZone(who, zone);
  const today = dayIn(zone);
  await stored(who, addDays(today, -2), 33);
  await stored(who, addDays(today, -30), 44);
  const room = await createRoom(who);
  await db.query(
    `UPDATE session_participants SET joined_at=now()-interval '100 days',
       left_at=now()-interval '100 days'+interval '30 minutes',
       last_seen_at=now()-interval '100 days'+interval '30 minutes' WHERE session_id=$1`, [room.activeSessionId]);
  const body = await metrics(who);
  expect(body.weeklyMinutes).toEqual(empty(today, 7).map((d) =>
    d.date === addDays(today, -2) ? { ...d, minutes: 33 } : d));
  expect(body).toMatchObject({ totalMinutes: 30, focusMinutes: 0, roomsJoined: 1 });
});

test('an open stay shows up before any event, and the read writes nothing', async () => {
  const { who, today } = await inside(20, 5);
  await stored(who, addDays(today, -1), 33);
  await stored(who, today, 999);
  const table = async () => (await db.query(
    'SELECT * FROM user_daily_metrics WHERE user_id=$1 ORDER BY metric_date', [who.user.id])).rows;
  const before = await table();
  const body = await metrics(who, '?days=2');
  // joined 20 min ago, last seen 5 min ago
  expect(body.weeklyMinutes).toEqual([{ date: addDays(today, -1), minutes: 33 }, { date: today, minutes: 15 }]);
  expect(body).toMatchObject({ totalMinutes: 15, focusMinutes: 0, currentStreak: 0 });
  expect(await table()).toEqual(before);
});

test('every day since the open stay began is measured fresh', async () => {
  const { who, today } = await inside(24 * 60 + 70, 24 * 60 + 10);
  const body = await metrics(who, '?days=2');
  expect(body.weeklyMinutes).toEqual([{ date: addDays(today, -1), minutes: 60 }, { date: today, minutes: 0 }]);
});

test('an attended cycle completed during an open stay counts for the streak before any event', async () => {
  const { who, room } = await inside(30, 0);
  await db.query(
    `WITH cycle AS (
       INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,ends_at,ended_at,sync_status)
       SELECT $1,$2,'focus',20,now()-interval '25 minutes',now()-interval '5 minutes',now()-interval '5 minutes','completed'
       RETURNING id, started_at, ended_at
     )
     INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) SELECT id,started_at,ended_at FROM cycle`,
    [room.id, room.activeSessionId]);
  expect(await metrics(who)).toMatchObject({ focusMinutes: 20, currentStreak: 1 });
});

test.each([
  ['survives today without a hit', [-1, -2], 2],
  ['includes today', [0, -1, -2], 3],
  ['stops at a gap', [0, -2, -3], 1],
  ['is over after a day without a hit', [-2, -3], 0],
])('the streak %s', async (_, offsets, expected) => {
  const who = await register();
  const zone = noonZone();
  await setZone(who, zone);
  for (const offset of offsets) await stored(who, addDays(dayIn(zone), offset), 10, true);
  // The streak is not cut off by the window that is shown.
  expect((await metrics(who, '?days=1')).currentStreak).toBe(expected);
});

test('leaving updates the stored day after the events job', async () => {
  const { who, room, today } = await inside(20, 5);
  await db.query(`UPDATE session_participants SET last_seen_at=clock_timestamp()-interval '10 seconds',
    joined_at=clock_timestamp()-interval '10 minutes 10 seconds' WHERE session_id=$1`, [room.activeSessionId]);
  await api.post('/api/rooms/' + room.id + '/leave').set(who.auth)
    .send({ roomId: room.id, sessionId: room.activeSessionId }).expect(200);
  await drain();
  expect((await db.query(
    `SELECT total_study_minutes AS n FROM user_daily_metrics WHERE user_id=$1`, [who.user.id])).rows)
    .toEqual([{ n: 10 }]);
  expect((await metrics(who, '?days=1')).weeklyMinutes).toEqual([{ date: today, minutes: 10 }]);
});
