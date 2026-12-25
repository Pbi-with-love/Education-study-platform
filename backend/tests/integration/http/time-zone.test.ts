import { expect, test, vi } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { runJob } from '../../helpers/boot.ts';

test('auth stores valid changes once and ignores invalid zones', async () => {
  for (const initial of ['Europe/Helsinki', 'UTC', 'Unknown/Name']) {
    const credentials = { email: crypto.randomUUID() + '@test.org', password: 'password' };
    let res = await api.post('/api/auth/register').send({ ...credentials, timeZone: initial }).expect(201);
    const id = res.body.user.id;
    const check = async (zone: string | null, count: number) => {
      expect((await db.query('SELECT timezone FROM user_profiles WHERE user_id=$1', [id])).rows[0].timezone).toBe(zone);
      expect((await db.query("SELECT payload FROM domain_events WHERE user_id=$1 AND type='user.timezone_changed'", [id])).rows)
        .toEqual(Array(count).fill({ payload: {} }));
    };
    if (initial !== 'Europe/Helsinki') {
      await check(initial === 'UTC' ? initial : null, initial === 'UTC' ? 1 : 0);
      continue;
    }
    await check(initial, 1);
    for (const timeZone of [initial, 'Invalid', 'Asia/Tokyo']) {
      res = await api.post('/api/auth/login').send({ ...credentials, timeZone }).expect(200);
      await check(timeZone === 'Asia/Tokyo' ? timeZone : initial, timeZone === 'Asia/Tokyo' ? 2 : 1);
    }
    for (const timeZone of ['Asia/Tokyo', 'BAD', 42, 'UTC']) {
      res = await api.post('/api/auth/refresh').set('Cookie', res.headers['set-cookie'][0].split(';')[0])
        .send({ timeZone }).expect(200);
      await check(timeZone === 'UTC' ? 'UTC' : 'Asia/Tokyo', timeZone === 'UTC' ? 3 : 2);
    }
  }
});

test('a zone known only to Intl cannot be saved', async () => {
  const { saveTimeZone } = await import('../../../src/modules/identity/services/onboarding.ts');
  const query = vi.fn().mockResolvedValue({ rows: [], rowCount: 0 });
  expect(await saveTimeZone(crypto.randomUUID(), 'Europe/Helsinki', { query })).toBe(false);
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][0]).toContain('pg_timezone_names');
});

test('events move a midnight stay and streak together', async () => {
  await db.query('UPDATE domain_events SET processed_at=clock_timestamp() WHERE processed_at IS NULL');
  const { auth, user } = await register();
  const start = '2025-03-10T23:30:00Z', end = '2025-03-10T23:55:00Z';
  const insert = async (sql: string, values: string[]) => (await db.query(sql + ' RETURNING id', values)).rows[0].id;
  const room = await insert("INSERT INTO study_rooms(title,slug) VALUES('Night',$1)", [crypto.randomUUID()]);
  const session = await insert('INSERT INTO room_sessions(room_id,started_at,ended_at) VALUES($1,$2,$3)', [room,start,end]);
  await db.query('INSERT INTO session_participants(session_id,user_id,joined_at,left_at,last_seen_at) VALUES($1,$2,$3,$4,$4)',
    [session,user.id,start,end]);
  const cycle = await insert(`INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,sync_status,ends_at,ended_at)
    VALUES($1,$2,'focus',25,$3,'completed',$4,$4)`, [room,session,start,end]);
  await db.query('INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) VALUES($1,$2,$3)', [cycle,start,end]);
  for (const [timeZone, day] of [['UTC', '2025-03-10'], ['Europe/Helsinki', '2025-03-11']]) {
    await api.put('/api/users/onboarding').set(auth).send({ skip: true, timeZone }).expect(200);
    await runJob('events');
    expect((await db.query(`SELECT to_char(metric_date,'YYYY-MM-DD') AS day,total_study_minutes,streak_day_hit
      FROM user_daily_metrics WHERE user_id=$1`, [user.id])).rows).toEqual([{ day, total_study_minutes: 25, streak_day_hit: true }]);
  }
});

test('failed zone event rolls back profile without rotating refresh token', async () => {
  const { res, user } = await register();
  const cookie = res.headers['set-cookie'][0].split(';')[0];
  const refresh = () => api.post('/api/auth/refresh').set('Cookie', cookie).send({ timeZone: 'Europe/Helsinki' });
  try {
    await db.query(`CREATE FUNCTION refuse_zone() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'zone failure'; END $$;
      CREATE TRIGGER refuse_zone BEFORE INSERT ON domain_events FOR EACH ROW
      WHEN (NEW.type='user.timezone_changed') EXECUTE FUNCTION refuse_zone()`);
    expect((await refresh().expect(500)).body.code).toBe('INTERNAL');
    expect((await db.query('SELECT timezone FROM user_profiles WHERE user_id=$1', [user.id])).rows[0].timezone).toBeNull();
  } finally {
    await db.query('DROP FUNCTION IF EXISTS refuse_zone() CASCADE');
  }
  await refresh().expect(200);
});
