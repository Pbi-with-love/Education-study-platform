import { setRandomInt, runJob } from '../../helpers/boot.ts';
import { spawnSync } from 'node:child_process';
import { beforeEach, expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { connect } from '../../helpers/socket.ts';
import { databaseUrl } from '../../helpers/env.ts';
import { noonZone, dayIn } from '../../helpers/clock.ts';
import { draws, session, timer, type Account } from '../../helpers/timers.ts';

const find = () => 0, miss = () => 1;
beforeEach(() => setRandomInt(miss));
const counted = (result = 0) => {
  const spy = vi.fn((_max: number) => result);
  setRandomInt(spy);
  return spy;
};
const day = '2025-03-10';

// A timer through the sockets and the jobs, with a silent viewer next to it.
async function liveTimer() {
  const owner = await register(), viewer = await register();
  const zone = noonZone();
  await db.query('UPDATE user_profiles SET timezone=$2 WHERE user_id=ANY($1)', [[owner.user.id, viewer.user.id], zone]);
  const room = await createRoom(owner);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const host = await connect(owner.token), silent = await connect(viewer.token);
  const ask = (event: string, data = {}) => host.timeout(6000).emitWithAck(event, { ...ids, ...data });
  await ask('room:join');
  expect(await silent.timeout(6000).emitWithAck('room:join', { roomId: room.id, lurk: true })).toMatchObject({ ok: true });
  expect(await ask('pomodoro:start', { durationMinutes: 25 })).toMatchObject({ ok: true });
  await db.query(`UPDATE pomodoro_cycles SET started_at=clock_timestamp()-interval '26 minutes',
    ends_at=clock_timestamp()-interval '1 minute' WHERE room_id=$1`, [room.id]);
  await db.query(`UPDATE pomodoro_segments p SET started_at=c.started_at FROM pomodoro_cycles c
    WHERE p.cycle_id=c.id AND c.room_id=$1`, [room.id]);
  await db.query(`UPDATE session_participants SET joined_at=clock_timestamp()-interval '30 minutes',
    last_seen_at=clock_timestamp() WHERE session_id=$1`, [ids.sessionId]);
  const events: string[] = [];
  host.onAny(name => events.push(name));
  await runJob('timer');
  await drain();
  const ended = (await db.query('SELECT ended_at FROM pomodoro_cycles WHERE room_id=$1', [room.id])).rows[0].ended_at;
  return { owner, viewer, today: dayIn(zone, ended), events };
}
const feed = async (who: Account) => (await db.query(
  'SELECT activity_type FROM activity_feed WHERE user_id=$1 ORDER BY activity_type', [who.user.id])).rows;
const notes = async (who: Account) =>
  (await db.query('SELECT type FROM notifications WHERE user_id=$1 ORDER BY type', [who.user.id])).rows;

test('a live flow: a miss and a find, no viewer draw, and no event, notification or feed row from either', async () => {
  const missed = await liveTimer();
  setRandomInt(find);
  const found = await liveTimer();
  expect(await draws(missed.owner)).toEqual([{ day: missed.today, item: null }]);
  expect(await draws(found.owner)).toEqual([{ day: found.today, item: 'plant' }]);
  expect(await draws(found.viewer)).toEqual([]);
  expect(found.events.sort()).toEqual(missed.events.sort());
  expect(await feed(found.owner)).toEqual(await feed(missed.owner));
  expect(await notes(found.owner)).toEqual(await notes(missed.owner));
});

test('the event handled again and a second timer that day give no second draw', async () => {
  const who = await register();
  const first = await timer([{ who }]);
  const spy = counted();
  await db.query('UPDATE domain_events SET processed_at=NULL WHERE id=$1', [first.eventId]);
  await drain();
  await timer([{ who }], day + 'T12:00:00.000Z');
  expect(await draws(who)).toEqual([{ day, item: null }]);
  expect(spy).not.toHaveBeenCalled();
});

test('two events at once give one draw', async () => {
  const who = await register();
  await drain();
  setRandomInt(find);
  await session([{ who }]);
  await session([{ who }], day + 'T12:00:00.000Z');
  const locker = await db.connect();
  const runs: Promise<unknown>[] = [];
  const waiting = (count: number) => vi.waitFor(async () => expect((await db.query(
    "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='advisory'")).rows)
    .toHaveLength(count), { timeout: 8000, interval: 20 });
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [who.user.id]);
    // The ticker is one runner too; a runner of our own makes sure there are two.
    runs.push(runJob('events'));
    await waiting(1);
    const { processEvents } = await import('../../../src/platform/events.ts');
    const { createContainer } = await import('../../../src/main/container.ts');
    const { config } = await import('../../../src/platform/config.ts');
    const second = createContainer(config, { write() {} }, find);
    const pg = await import('../../../src/platform/db.ts');
    const pool = pg.createPool(databaseUrl, false);
    runs.push(processEvents(pool, second.logger, second.eventHandlers).finally(async () => {
      await pool.end();
      await second.closeStores();
    }));
    await waiting(2);
    await locker.query('COMMIT');
    await Promise.all(runs);
  } finally {
    locker.release(true);
    await Promise.allSettled(runs);
  }
  await drain();
  expect(await draws(who)).toEqual([{ day, item: 'plant' }]);
});

test('two in one session: only the one who attended enough draws', async () => {
  const stayed = await register(), briefly = await register();
  await timer([{ who: stayed }, { who: briefly, to: day + 'T10:05:00.000Z' }]);
  expect(await draws(stayed)).toEqual([{ day, item: null }]);
  expect(await draws(briefly)).toEqual([]);
});

test('a break and a cancelled timer give none', async () => {
  const who = await register();
  const spy = counted();
  await timer([{ who }], undefined, undefined, { type: 'short_break' });
  await timer([{ who }], undefined, undefined, { status: 'cancelled' });
  expect(await draws(who)).toEqual([]);
  expect(spy).not.toHaveBeenCalled();
});

test('the day is the local day of the end of the timer', async () => {
  const who = await register();
  await db.query("UPDATE user_profiles SET timezone='Asia/Ho_Chi_Minh' WHERE user_id=$1", [who.user.id]);
  // Midnight there is 17:00Z.
  await timer([{ who }], day + 'T16:00:00.000Z', day + 'T16:55:00.000Z');
  await timer([{ who }], day + 'T16:56:00.000Z', day + 'T17:21:00.000Z');
  expect((await draws(who)).map(d => d.day)).toEqual([day, '2025-03-11']);
});

test('off draws nothing and is not made up for; found items stay', async () => {
  const who = await register();
  const put = (surprisesOn: boolean) => api.put('/api/users/desk').set(who.auth).send({ surprisesOn }).expect(200);
  setRandomInt(find);
  await timer([{ who }]);
  await put(false);
  await timer([{ who }], '2025-03-11T10:00:00.000Z');
  expect(await draws(who)).toEqual([{ day, item: 'plant' }]);
  await put(true);
  await timer([{ who }], '2025-03-12T10:00:00.000Z');
  expect(await draws(who)).toEqual([{ day, item: 'plant' }, { day: '2025-03-12', item: 'mug' }]);
});

test('each find is a new item, and with all eight there is no draw', async () => {
  const who = await register();
  setRandomInt(find);
  for (let i = 1; i <= 8; i++) await timer([{ who }], '2025-04-0' + i + 'T10:00:00.000Z');
  expect((await draws(who)).map(d => d.item))
    .toEqual(['plant', 'mug', 'rubber_duck', 'globe', 'telescope', 'puzzle', 'radio', 'rocket']);
  const spy = counted();
  await timer([{ who }], '2025-04-09T10:00:00.000Z');
  expect(await draws(who)).toHaveLength(8);
  expect(spy).not.toHaveBeenCalled();
});

test('a rebuild draws nothing and changes neither table', async () => {
  const who = await register(), undrawn = await register();
  setRandomInt(find);
  await timer([{ who }]);
  await timer([{ who: undrawn }], undefined, undefined, { event: false });
  await api.put('/api/users/desk').set(who.auth).send({ isVisible: true }).expect(200);
  const tables = async () => [
    (await db.query('SELECT * FROM desks ORDER BY user_id')).rows,
    (await db.query('SELECT * FROM surprise_draws ORDER BY user_id,day')).rows,
  ];
  const before = await tables();
  const result = spawnSync('npm', ['run', 'progress:rebuild'], { cwd: new URL('../../../', import.meta.url),
    env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: 'utf8', timeout: 60_000 });
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(await tables()).toEqual(before);
  expect(await draws(undrawn)).toEqual([]);
}, 90_000);
