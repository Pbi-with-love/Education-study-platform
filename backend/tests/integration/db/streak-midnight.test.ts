import pino from 'pino';
const logger = pino({ level: 'silent' });
import pg from 'pg';
import { afterAll, expect, test, vi } from 'vitest';
import { createIdentityModule } from '../../../src/modules/identity/index.ts';
import { createProgressModule } from '../../../src/modules/progress/index.ts';
import { createSessionsModule } from '../../../src/modules/sessions/index.ts';
import { createPool } from '../../../src/platform/db.ts';
import { databaseUrl } from '../../helpers/env.ts';

const db = new pg.Pool({ connectionString: databaseUrl });
const pool = createPool(databaseUrl, false);
afterAll(() => Promise.all([db.end(), pool.end()]));
const events = () => import('../../../src/platform/events.ts');

const fakes = {
  rooms: {
    primaryTopics: async () => new Map(),
    roomTitles: async (ids: string[]) => new Map(ids.map(id => [id, 'Study'])),
    topicsByIds: async () => new Map(),
    countJoinedRooms: async () => 0,
    groupIdOf: async () => null,
  },
  groups: { group: vi.fn(), members: vi.fn(), requireMember: vi.fn() },
  discussion: { countMessages: async () => 0 },
  notifyUser: vi.fn(),
};
const sessions = createSessionsModule({ pool, rooms: {} } as unknown as Parameters<typeof createSessionsModule>[0]);
const identity = createIdentityModule({ pool, config: {} } as unknown as Parameters<typeof createIdentityModule>[0]);
const insert = async (sql: string, values: unknown[]) => (await db.query(sql + ' RETURNING id', values)).rows[0].id;
const user = () => insert('INSERT INTO users(email) VALUES ($1)', [crypto.randomUUID() + '@midnight.test']);
const skipWaiting = () => db.query('UPDATE domain_events SET processed_at=clock_timestamp() WHERE processed_at IS NULL');

test('a cycle completed after midnight gives its streak day to someone who left before midnight', async () => {
  const { recordEvents, processEvents } = await events();
  const progress = createProgressModule({ pool, identity, sessions, ...fakes });
  await skipWaiting();
  const u = await user();
  const roomId = await insert("INSERT INTO study_rooms(title,slug) VALUES ('Study',$1)", [crypto.randomUUID()]);
  const sessionId = await insert(
    "INSERT INTO room_sessions(room_id,started_at,ended_at) VALUES ($1,'2025-01-01','2025-12-31')", [roomId]);
  const joinedAt = '2025-03-10T23:40:00.000Z', leftAt = '2025-03-10T23:58:00.000Z', end = '2025-03-11T00:05:00.000Z';
  await db.query(
    'INSERT INTO session_participants(session_id,user_id,joined_at,left_at,last_seen_at) VALUES ($1,$2,$3,$4,$4)',
    [sessionId, u, joinedAt, leftAt]);
  const rows = async () => (await db.query(
    `SELECT to_char(metric_date,'YYYY-MM-DD') AS date, total_study_minutes AS study, focus_minutes AS focus,
       rooms_joined AS rooms, streak_day_hit AS streak FROM user_daily_metrics WHERE user_id=$1 ORDER BY metric_date`,
    [u])).rows;
  await recordEvents(db, [{ type: 'session.left', roomId, sessionId, userId: u, payload: { joinedAt, leftAt } }]);
  await processEvents(pool, logger, progress.eventHandlers);

  const cycleId = await insert(
    `INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,sync_status,ends_at,ended_at)
     VALUES ($1,$2,'focus',25,$3,'completed',$4,$4)`, [roomId, sessionId, joinedAt, end]);
  await db.query('INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) VALUES ($1,$2,$3)', [cycleId, joinedAt, end]);
  await recordEvents(db, [{ type: 'focus.completed', roomId, sessionId, payload: { cycleId, startedAt: joinedAt, endedAt: end } }]);
  await processEvents(pool, logger, progress.eventHandlers);

  const expected = [
    { date: '2025-03-10', study: 18, focus: 18, rooms: 1, streak: false },
    { date: '2025-03-11', study: 0, focus: 0, rooms: 0, streak: true },
  ];
  expect(await rows()).toEqual(expected);
  await db.query('DELETE FROM user_daily_metrics WHERE user_id=$1', [u]);
  await progress.rebuild();
  expect(await rows()).toEqual(expected);
});

test('a handler with several users locks them in sorted order', async () => {
  const { recordEvents, processEvents } = await events();
  const [low, high] = [await user(), await user()].sort();
  const forward = crypto.randomUUID(), backward = crypto.randomUUID();
  const progress = createProgressModule({
    pool,
    identity,
    ...fakes,
    sessions: {
      ...sessions,
      sessionUserIds: async (id: string) => (id === forward ? [low, high] : [high, low]),
      studyDays: async () => [],
    },
  });
  await skipWaiting();
  await recordEvents(db, [forward, backward].map((sessionId) =>
    ({ type: 'focus.completed', sessionId, payload: { startedAt: '2025-03-10T10:00:00.000Z' } })));
  const waiting = (count: number) => vi.waitFor(async () => expect((await db.query(
    "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='advisory'")).rows)
    .toHaveLength(count), { timeout: 8000, interval: 20 });
  const locker = await db.connect();
  const runs: Promise<unknown>[] = [];
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [low]);
    // The first runner queues for the low user first; unsorted, the second would hold the high one.
    runs.push(processEvents(pool, logger, progress.eventHandlers));
    await waiting(1);
    runs.push(processEvents(pool, logger, progress.eventHandlers));
    await waiting(2);
    await locker.query('COMMIT');
    await Promise.all(runs);
  } finally {
    locker.release(true);
    await Promise.allSettled(runs);
  }
  expect((await db.query(
    "SELECT last_error FROM domain_events WHERE session_id=ANY($1) AND (processed_at IS NULL OR attempts>0)",
    [[forward, backward]])).rows).toEqual([]);
}, 30_000);
