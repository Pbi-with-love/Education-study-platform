import pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { createSessionsModule } from '../../../src/modules/sessions/index.ts';
import { createIdentityModule } from '../../../src/modules/identity/index.ts';
import { createPool } from '../../../src/platform/db.ts';
import { databaseUrl } from '../../helpers/env.ts';

const db = new pg.Pool({ connectionString: databaseUrl });
const pool = createPool(databaseUrl, false);
afterAll(() => Promise.all([db.end(), pool.end()]));

// studyDays, studyTotals, openStaySince and sessionUserIds only read the database.
const sessions = createSessionsModule({ pool, rooms: {} } as unknown as Parameters<typeof createSessionsModule>[0]);
const identity = createIdentityModule({ pool, config: {} } as unknown as Parameters<typeof createIdentityModule>[0]);

const at = (time: string, day = '2025-03-10') => new Date(day + 'T' + time + 'Z');
const insert = async (sql: string, values: unknown[]) => (await db.query(sql + ' RETURNING id', values)).rows[0].id;
const user = () => insert('INSERT INTO users(email) VALUES ($1)', [crypto.randomUUID() + '@study.test']);
const room = () => insert("INSERT INTO study_rooms(title,slug) VALUES ('Study',$1)", [crypto.randomUUID()]);
async function session(roomId?: string) {
  const room_id = roomId ?? await room();
  const id = await insert(
    "INSERT INTO room_sessions(room_id,started_at,ended_at) VALUES ($1,'2025-01-01','2025-12-31')", [room_id]);
  return { id, roomId: room_id };
}
type Session = Awaited<ReturnType<typeof session>>;
// left = null is an open stay, which counts up to lastSeen.
const stay = (s: Session, userId: string, joined: Date, left: Date | null, lastSeen = left ?? joined) => db.query(
  `INSERT INTO session_participants(session_id,user_id,joined_at,left_at,last_seen_at,room_id,seat_number)
   VALUES ($1,$2,$3,$4,$5,$6,(SELECT count(*)+1 FROM session_participants WHERE room_id=$6 AND left_at IS NULL))`,
  [s.id, userId, joined, left, lastSeen, s.roomId]);
type Cycle = {
  type?: 'focus' | 'short_break';
  status?: 'completed' | 'cancelled' | 'running';
  end?: Date; // ended_at of the cycle, or ends_at while it runs; default: the end of the last segment
};
async function cycle(s: Session, segments: [Date, Date | null][], { type = 'focus', status = 'completed', end }: Cycle = {}) {
  const last = end ?? segments.at(-1)![1]!;
  const running = status === 'running';
  const id = await insert(
    `INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,sync_status,ends_at,ended_at)
     VALUES ($1,$2,$3,25,$4,$5,$6,$7)`,
    [s.roomId, s.id, type, segments[0][0], status, last, running ? null : last]);
  for (const [from, to] of segments)
    await db.query('INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) VALUES ($1,$2,$3)', [id, from, to]);
}
async function days(userId: string, zone = 'UTC', since: Date | null = null) {
  return (await sessions.studyDays(userId, zone, since)).toSorted((a, b) => a.date.localeCompare(b.date));
}
const day = (date: string, studyMinutes: number, focusMinutes: number, streakDay: boolean, rooms = 1) =>
  ({ date, studyMinutes, focusMinutes, rooms, streakDay });
async function check(userId: string, expected: ReturnType<typeof day>[], zone = 'UTC') {
  expect(await days(userId, zone)).toEqual(expected);
  const sum = (key: 'studyMinutes' | 'focusMinutes') => expected.reduce((n, d) => n + d[key], 0);
  expect(await sessions.studyTotals(userId))
    .toEqual({ studyMinutes: sum('studyMinutes'), focusMinutes: sum('focusMinutes') });
}

test('a new user has no days and zero totals', async () => {
  await check(await user(), []);
});

test('full attendance', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('09:55'), at('10:35'));
  await cycle(s, [[at('10:00'), at('10:25')]]);
  // study 09:55-10:35 = 40; focus 10:00-10:25 = 25
  await check(u, [day('2025-03-10', 40, 25, true)]);
});

test('pause and resume: the pause is study but not focus', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('10:00'), at('10:35'));
  await cycle(s, [[at('10:00'), at('10:10')], [at('10:20'), at('10:35')]]);
  // study 35; focus 10 + 15 = 25
  await check(u, [day('2025-03-10', 35, 25, true)]);
});

test('attended is half of the time the timer ran, not of the wall clock', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('10:00'), at('10:05'));
  await cycle(s, [[at('10:00'), at('10:05')], [at('10:30'), at('10:35')]]);
  // the timer ran 5 + 5 = 10; present 5 of it
  await check(u, [day('2025-03-10', 5, 5, true)]);
});

test('late join', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('10:15'), at('10:30'));
  await cycle(s, [[at('10:00'), at('10:25')]]);
  // study 15; focus 10:15-10:25 = 10, less than 12.5
  await check(u, [day('2025-03-10', 15, 10, false)]);
});

test('early leave', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('09:55'), at('10:15'));
  await cycle(s, [[at('10:00'), at('10:25')]]);
  // study 20; focus 10:00-10:15 = 15, at least 12.5
  await check(u, [day('2025-03-10', 20, 15, true)]);
});

test('a drop and return in a second stay count together', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('10:00'), at('10:07'));
  await stay(s, u, at('10:18'), at('10:25'));
  await cycle(s, [[at('10:00'), at('10:25')]]);
  // 7 + 7 = 14 of 25; each stay alone is under half
  await check(u, [day('2025-03-10', 14, 14, true)]);
});

test('a cancelled cycle counts what ran, left before or after the cancel', async () => {
  const s = await session(), before = await user(), after = await user();
  await stay(s, before, at('10:00'), at('10:07'));
  await stay(s, after, at('10:00'), at('10:20'));
  await cycle(s, [[at('10:00'), at('10:12')]], { status: 'cancelled' });
  await check(before, [day('2025-03-10', 7, 7, false)]);
  await check(after, [day('2025-03-10', 20, 12, false)]);
});

test('breaks count as study only', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('10:25'), at('10:30'));
  await cycle(s, [[at('10:25'), at('10:30')]], { type: 'short_break' });
  await check(u, [day('2025-03-10', 5, 0, false)]);
});

test('a segment still running counts up to the last confirmed moment, without a streak day', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('09:50'), null, at('10:20'));
  await cycle(s, [[at('10:00'), null]], { status: 'running', end: at('10:25') });
  // study 09:50-10:20 = 30; focus 10:00-10:20 = 20
  await check(u, [day('2025-03-10', 30, 20, false)]);
});

test('midnight in Asia/Ho_Chi_Minh', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('16:40'), at('17:30'));
  await cycle(s, [[at('16:50'), at('17:15')]]);
  // local midnight is 17:00Z: 20 + 30 study, 10 + 15 focus, streak on the day the cycle ended
  await check(u, [day('2025-03-10', 20, 10, false), day('2025-03-11', 30, 15, true)], 'Asia/Ho_Chi_Minh');
});

test('America/New_York: the day with 23 hours', async () => {
  const s = await session(), u = await user();
  // 03-09 runs from 05:00Z to 04:00Z the next day
  await stay(s, u, at('04:00', '2025-03-09'), at('05:00', '2025-03-10'));
  await check(u, [day('2025-03-08', 60, 0, false), day('2025-03-09', 23 * 60, 0, false),
    day('2025-03-10', 60, 0, false)], 'America/New_York');
});

test('America/New_York: the day with 25 hours', async () => {
  const s = await session(), u = await user();
  // 11-02 runs from 04:00Z to 05:00Z the next day
  await stay(s, u, at('03:00', '2025-11-02'), at('06:00', '2025-11-03'));
  await check(u, [day('2025-11-01', 60, 0, false), day('2025-11-02', 25 * 60, 0, false),
    day('2025-11-03', 60, 0, false)], 'America/New_York');
});

test.each([
  ['Asia/Ho_Chi_Minh', 'Asia/Ho_Chi_Minh'],
  ['America/New_York', 'America/New_York'],
  [null, 'UTC'],
  ['', 'UTC'],
  ['+07:00', 'UTC'],
  ['Mars/Olympus', 'UTC'],
  ['not a zone', 'UTC'],
])('a stored time zone %j is read as %s', async (stored, expected) => {
  const u = await user();
  await db.query('INSERT INTO user_profiles(user_id,username,timezone) VALUES ($1,$2,$3)',
    [u, 'z' + crypto.randomUUID().slice(0, 12), stored]);
  expect(await identity.timeZone(u)).toBe(expected);
});

test('no time zone for an unknown user; userIds lists every user', async () => {
  const u = await user();
  expect(await identity.timeZone(crypto.randomUUID())).toBeNull();
  const ids = await identity.userIds();
  expect(ids).toContain(u);
  expect(ids).toHaveLength((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n);
});

test('two rooms at once count once, and rooms counts different rooms', async () => {
  const a = await session(), b = await session(), u = await user();
  await stay(a, u, at('10:00'), at('10:30'));
  await stay(b, u, at('10:15'), at('10:45'));
  await cycle(a, [[at('10:00'), at('10:25')]]);
  await cycle(b, [[at('10:15'), at('10:40')]]);
  // study 10:00-10:45 = 45; focus 10:00-10:40 = 40
  await check(u, [day('2025-03-10', 45, 40, true, 2)]);
  const again = await session(a.roomId);
  await stay(again, u, at('11:00'), at('11:10'));
  await check(u, [day('2025-03-10', 55, 40, true, 2)]);
});

test('a stay seen only over HTTP counts nothing', async () => {
  const s = await session(), closed = await user(), open = await user();
  await stay(s, closed, at('10:00'), at('10:00'));
  await stay(s, open, at('10:00'), null);
  await cycle(s, [[at('09:00'), at('11:00')]]);
  await check(closed, []);
  await check(open, []);
});

test('40 stays of 20 s over 40 days: the total is off by less than a minute', async () => {
  const s = await session(), u = await user();
  for (let i = 0; i < 40; i++) {
    const from = new Date(at('10:00').getTime() + i * 86_400_000);
    await stay(s, u, from, new Date(from.getTime() + 20_000));
  }
  // 40 * 20 s = 13.33 min
  expect(await sessions.studyTotals(u)).toEqual({ studyMinutes: 13, focusMinutes: 0 });
});

test('a day is rounded once, not once per stay', async () => {
  const s = await session(), u = await user();
  for (const minute of ['10:00', '10:05', '10:10'])
    await stay(s, u, at(minute + ':00'), at(minute + ':20'));
  await cycle(s, [[at('10:00'), at('10:25')]]);
  // 3 * 20 s = 1 min
  await check(u, [day('2025-03-10', 1, 1, false)]);
});

describe('attended at half of a 20 minute cycle', () => {
  test.each([['10:09:59', false], ['10:10:00', true]])('leaving at %s: %s', async (left, attended) => {
    const s = await session(), u = await user();
    await stay(s, u, at('10:00'), at(left));
    await cycle(s, [[at('10:00'), at('10:20')]]);
    // 9:59 and 10:00 both round to 10 minutes
    await check(u, [day('2025-03-10', 10, 10, attended)]);
  });
});

test('since limits the days written, not the data: a cycle over midnight', async () => {
  const s = await session(), u = await user();
  await stay(s, u, at('23:40'), at('00:02', '2025-03-11'));
  await cycle(s, [[at('23:40'), at('00:10', '2025-03-11')]]);
  // 22 of 30 minutes, 20 of them before midnight
  const first = day('2025-03-10', 20, 20, false), second = day('2025-03-11', 2, 2, true);
  await check(u, [first, second]);
  expect(await days(u, 'UTC', at('00:01', '2025-03-11'))).toEqual([second]);
  expect(await days(u, 'UTC', at('23:50'))).toEqual([first, second]);
});

test('openStaySince is the earliest open stay, sessionUserIds everyone with a stay', async () => {
  const a = await session(), b = await session(), u = await user(), other = await user();
  expect(await sessions.openStaySince(u)).toBeNull();
  await stay(a, u, at('08:00'), at('09:00'));
  await stay(a, u, at('11:00'), at('11:30'));
  await stay(b, u, at('10:00'), null);
  await stay(a, other, at('07:00'), null);
  expect(await sessions.openStaySince(u)).toEqual(at('10:00'));
  expect((await sessions.sessionUserIds(a.id)).toSorted()).toEqual([u, other].toSorted());
});
