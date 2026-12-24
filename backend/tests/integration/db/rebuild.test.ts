import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runJob } from '../../helpers/boot.ts';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { connect } from '../../helpers/socket.ts';
import { databaseUrl } from '../../helpers/env.ts';

const rebuild = (url = databaseUrl) => spawnSync('npm', ['run', 'progress:rebuild'], {
  cwd: new URL('../../../', import.meta.url),
  env: { ...process.env, DATABASE_URL: url },
  encoding: 'utf8',
  timeout: 60_000,
});
function succeeds(users: number) {
  const result = rebuild();
  expect(result.status, result.stdout + result.stderr).toBe(0);
  expect(result.stdout.trim().split('\n').at(-1)).toMatch(new RegExp('\\b' + users + '\\b'));
}

test('a rebuild gives the rows of the live handlers, repeats and replaces wrong rows', async () => {
  const owner = await register(), vietnam = await register(), newYork = await register(), idle = await register();
  const room = await createRoom(owner);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const zones = [[vietnam, 'Asia/Ho_Chi_Minh'], [newYork, 'America/New_York']] as const;
  for (const [who, zone] of zones)
    await db.query('UPDATE user_profiles SET timezone=$2 WHERE user_id=$1', [who.user.id, zone]);
  const host = await connect(owner.token);
  const ask = (event: string, data = {}) => host.timeout(6000).emitWithAck(event, { ...ids, ...data });
  await ask('room:join');
  await ask('pomodoro:start', { durationMinutes: 25 });
  for (const who of [vietnam, newYork]) await api.post('/api/rooms/' + room.id + '/join').set(who.auth).expect(200);
  await ask('room:leave');

  const at = (time: string) => '2025-03-10T' + time + 'Z';
  await db.query("UPDATE room_sessions SET started_at=$2 WHERE id=$1", [ids.sessionId, at('16:00')]);
  await db.query('UPDATE pomodoro_cycles SET started_at=$2, ends_at=$3 WHERE room_id=$1',
    [ids.roomId, at('16:45'), at('17:10')]);
  await db.query(`UPDATE pomodoro_segments SET started_at=$2 WHERE cycle_id IN
    (SELECT id FROM pomodoro_cycles WHERE room_id=$1)`, [ids.roomId, at('16:45')]);
  const move = (who: typeof owner, joined: string, seen: string, left: string | null) => db.query(
    `UPDATE session_participants SET joined_at=$3, last_seen_at=$4, left_at=$5
     WHERE session_id=$1 AND user_id=$2`, [ids.sessionId, who.user.id, at(joined), at(seen), left && at(left)]);
  await move(owner, '16:30', '17:40', '17:40');
  await move(vietnam, '16:40', '17:30', null);
  await move(newYork, '16:50', '17:00', null);
  await runJob('timer');
  await runJob('attendance');
  await drain();

  const users = [owner, vietnam, newYork, idle].map((a) => a.user.id);
  const table = async () => (await db.query(
    `SELECT *, to_char(metric_date,'YYYY-MM-DD') AS metric_date FROM user_daily_metrics
     WHERE user_id=ANY($1) ORDER BY array_position($1, user_id), user_daily_metrics.metric_date`, [users])).rows;
  const row = (who: typeof owner, metric_date: string, study: number, focus: number, hit: boolean) =>
    expect.objectContaining({ user_id: who.user.id, metric_date, total_study_minutes: study,
      focus_minutes: focus, rooms_joined: 1, streak_day_hit: hit });
  const live = await table();
  // cycle 16:45-17:10Z. Vietnam midnight is 17:00Z. New York: 12:50-13:00, 10 of 25 minutes.
  expect(live).toEqual([
    row(owner, '2025-03-10', 70, 25, true),
    row(vietnam, '2025-03-10', 20, 15, false),
    row(vietnam, '2025-03-11', 30, 10, true),
    row(newYork, '2025-03-10', 10, 10, false),
  ]);
  const everyone = (await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n;

  await db.query('DELETE FROM user_daily_metrics WHERE user_id=ANY($1)', [users]);
  succeeds(everyone);
  expect(await table()).toEqual(live);
  succeeds(everyone);
  expect(await table()).toEqual(live);

  await db.query('UPDATE user_daily_metrics SET total_study_minutes=999, streak_day_hit=true WHERE user_id=ANY($1)', [users]);
  await db.query(`INSERT INTO user_daily_metrics(user_id,metric_date,total_study_minutes)
    VALUES ($1,'2001-01-01',5), ($2,'2030-01-01',5)`, [vietnam.user.id, idle.user.id]);
  succeeds(everyone);
  expect(await table()).toEqual(live);
}, 180_000);

test('a rebuild waits for the lock of a user before it writes their rows', async () => {
  const who = await register();
  await db.query("INSERT INTO user_daily_metrics(user_id,metric_date,total_study_minutes) VALUES ($1,'2001-01-01',5)",
    [who.user.id]);
  const locker = await db.connect();
  const count = async () => (await db.query(
    'SELECT count(*)::int AS n FROM user_daily_metrics WHERE user_id=$1', [who.user.id])).rows[0].n;
  let child: ReturnType<typeof spawn> | undefined;
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [who.user.id]);
    child = spawn('npm', ['run', 'progress:rebuild'], {
      cwd: new URL('../../../', import.meta.url), env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'ignore',
    });
    const exit = new Promise((resolve) => child!.on('exit', resolve));
    await vi.waitFor(async () => expect((await db.query(
      `SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='advisory'`)).rows)
      .toHaveLength(1), { timeout: 60_000, interval: 100 });
    expect(await count()).toBe(1);
    await locker.query('COMMIT');
    expect(await exit).toBe(0);
    expect(await count()).toBe(0);
  } finally {
    child?.kill();
    locker.release(true);
  }
}, 120_000);

test('a failed rebuild exits 1 with the error', () => {
  const result = rebuild(databaseUrl.replace('?', '_missing?'));
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).toMatch(/_missing.*does not exist/);
});

test('the migration guide says to run the rebuild once', () => {
  expect(readFileSync('migrations/README.md', 'utf8')).toContain('progress:rebuild');
});
