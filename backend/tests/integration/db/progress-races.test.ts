import { errors, stream } from '../../helpers/boot.ts';
import { runJob } from '../../helpers/boot.ts';
import { afterAll, expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';

async function blocked(kind: 'Lock' | 'advisory', count: number) {
  await vi.waitFor(async () => expect((await db.query(
    `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database()
     AND ${kind === 'Lock' ? "wait_event_type='Lock'" : "wait_event='advisory'"}`)).rows[0].n)
    .toBe(count), { timeout: 8000, interval: 20 });
}
async function room() {
  const owner = await register();
  const requestId = crypto.randomUUID();
  const created = await createRoom(owner, undefined, { requestId });
  const ids = { roomId: created.id as string, sessionId: created.activeSessionId as string };
  const path = '/api/rooms/' + ids.roomId;
  const leaveOwner = () => api.delete('/api/library/entries/' + requestId).set(owner.auth).expect(200);
  return { owner, ids, path, leaveOwner };
}

test.each([['the host stays', false], ['it is the last stay', true]])(
  'leave, stale job and kick on one stay at once close it once: %s', async (_, last) => {
    const { owner, ids, path, leaveOwner } = await room();
    const member = await register();
    const requestId = crypto.randomUUID();
    await api.post(path + '/join').set(member.auth).send({ requestId }).expect(200);
    if (last) await leaveOwner();
    await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '5 minutes',
      last_seen_at=last_seen_at-interval '2 minutes' WHERE session_id=$1 AND user_id=$2`,
      [ids.sessionId, member.user.id]);
    const locker = await db.connect();
    let actions: Promise<unknown>[] = [];
    try {
      await locker.query('BEGIN');
      await locker.query('SELECT id FROM study_rooms WHERE id=$1 FOR UPDATE', [ids.roomId]);
      actions = [
        api.delete('/api/library/entries/' + requestId).set(member.auth).expect(200).then((r) => r),
        runJob('attendance'),
        api.patch(path + '/members/' + member.user.id).set(owner.auth).send({ action: 'kick' }).expect(200)
          .then((r) => r),
      ];
      await blocked('Lock', 3);
      await locker.query('COMMIT');
      await Promise.all(actions);
    } finally {
      locker.release(true);
      await Promise.allSettled(actions);
    }
    const stays = (await db.query(
      `SELECT left_at, left_at=last_seen_at AS exact FROM session_participants WHERE session_id=$1 AND user_id=$2`,
      [ids.sessionId, member.user.id])).rows;
    expect(stays).toEqual([{ left_at: expect.any(Date), exact: true }]);
    const events = (await db.query(
      'SELECT type, user_id, payload FROM domain_events WHERE session_id=$1 ORDER BY id', [ids.sessionId])).rows;
    const left = events.filter((e) => e.type === 'session.left' && e.user_id === member.user.id);
    expect(left).toHaveLength(1);
    expect(Math.abs(new Date(left[0].payload.leftAt).getTime() - stays[0].left_at.getTime())).toBeLessThanOrEqual(1);
    expect(events.filter((e) => e.type === 'session.ended')).toHaveLength(Number(last));
  });

test('a recompute reads the stays only after it has the lock of the user', async () => {
  const { owner, ids, leaveOwner } = await room();
  await drain();
  const move = (minutes: number) => db.query(
    `UPDATE session_participants SET joined_at='2025-03-10T10:00Z'::timestamptz,
       last_seen_at='2025-03-10T10:00Z'::timestamptz+$2*interval '1 minute',
       left_at='2025-03-10T10:00Z'::timestamptz+$2*interval '1 minute' WHERE session_id=$1`, [ids.sessionId, minutes]);
  await leaveOwner();
  await move(10);
  // The leave event still says it joined today; this one recomputes from 2025.
  await db.query(`UPDATE domain_events SET payload=jsonb_set(payload,'{joinedAt}','"2025-03-10T10:00:00.000Z"')
    WHERE session_id=$1 AND type='session.left'`, [ids.sessionId]);
  const locker = await db.connect();
  let run: Promise<unknown> = Promise.resolve();
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [owner.user.id]);
    run = runJob('events');
    await blocked('advisory', 1);
    await move(20);
    await locker.query('COMMIT');
    await run;
  } finally {
    locker.release(true);
    await run;
  }
  expect((await db.query('SELECT total_study_minutes AS n FROM user_daily_metrics WHERE user_id=$1',
    [owner.user.id])).rows).toEqual([{ n: 20 }]);
});

let stopSecond: (() => Promise<void>) | undefined;
afterAll(() => stopSecond?.());

test('100 waiting events of one session with 20 people, two runners, people joining and leaving', async () => {
  const { owner, ids, path } = await room();
  const joiners = await Promise.all(Array.from({ length: 5 }, () => register()));
  for (const who of joiners) await api.post(path + '/join').set(who.auth).expect(200);
  const past: string[] = (await db.query(
    `INSERT INTO users(email) SELECT gen_random_uuid() || '@race.test' FROM generate_series(1,14) RETURNING id`))
    .rows.map((r) => r.id);
  await db.query(
    `INSERT INTO session_participants(session_id,user_id,joined_at,left_at,last_seen_at)
     SELECT $1, u, now()-interval '10 minutes', now()-interval '5 minutes', now()-interval '5 minutes'
     FROM unnest($2::uuid[]) u`, [ids.sessionId, past]);
  const people = [owner.user.id as string, ...joiners.map((j) => j.user.id as string), ...past].sort();
  expect(people).toHaveLength(20);

  await db.query('UPDATE domain_events SET processed_at=now() WHERE processed_at IS NULL');
  // 50 focus.completed (all 20 people each) and 50 session.left (one person each), taking turns.
  await db.query(
    `INSERT INTO domain_events(type,room_id,session_id,user_id,payload)
     SELECT CASE WHEN n%2=1 THEN 'focus.completed' ELSE 'session.left' END, $1, $2,
       CASE WHEN n%2=0 THEN ($3::uuid[])[1 + (n*7)%20] END,
       jsonb_build_object('cycleId', gen_random_uuid(), 'startedAt', now()-interval '10 minutes',
         'joinedAt', now()-interval '10 minutes', 'endedAt', now(), 'leftAt', now())
     FROM generate_series(1,100) n ORDER BY n`, [ids.roomId, ids.sessionId, people]);

  const { createContainer } = await import('../../../src/main/container.ts');
  const { config } = await import('../../../src/platform/config.ts');
  const second = createContainer(config, stream);
  stopSecond = async () => {
    await second.ticker.stop();
    await second.closeStores();
  };
  const log = errors();
  const locker = await db.connect();
  let work: Promise<unknown>[] = [];
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [people[10]]);
    work = [runJob('events'), second.ticker.run('events')];
    await blocked('advisory', 2);
    const churn = joiners.map(async (who) => {
      for (let i = 0; i < 3; i++) {
        await api.post(path + '/leave').set(who.auth).send(ids).expect(200);
        await api.post(path + '/join').set(who.auth).expect(200);
      }
    });
    work.push(...churn);
    await locker.query('COMMIT');
    await Promise.all(work);
  } finally {
    locker.release(true);
    await Promise.allSettled(work);
  }
  const waiting = async () => (await db.query(
    'SELECT count(*)::int AS n FROM domain_events WHERE session_id=$1 AND processed_at IS NULL',
    [ids.sessionId])).rows[0].n;
  // The churn wrote 30 more; a run takes at most 100.
  for (let i = 0; i < 3 && await waiting(); i++) await runJob('events');
  expect(await waiting()).toBe(0);
  expect((await db.query('SELECT type, last_error FROM domain_events WHERE session_id=$1 AND attempts>0',
    [ids.sessionId])).rows).toEqual([]);
  expect(log()).toHaveLength(0);
  expect((await db.query('SELECT count(DISTINCT user_id)::int AS n FROM user_daily_metrics WHERE user_id=ANY($1)',
    [past])).rows[0].n).toBe(14);
}, 90_000);
