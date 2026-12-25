import { expect, test, vi } from 'vitest';
import { logs } from '../../helpers/boot.ts';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';
import { client, connect, waitFor } from '../../helpers/socket.ts';
import { describeError } from '../../../src/platform/logger.ts';

const path = '/api/users/me';
const remove = (who: Awaited<ReturnType<typeof register>>) => api.delete(path).set(who.auth).send({ password: 'password' });

async function orphans(...ids: (string | undefined)[]) {
  return (await db.query("SELECT id FROM study_rooms WHERE status='active' AND host_user_id IS NULL AND id=ANY($1)",
    [ids.filter(Boolean)])).rows;
}

test('a room without a host names a deleted user', async () => {
  const me = await register(), other = await register(), room = await createRoom(me);
  await api.post('/api/rooms/' + room.id + '/join').set(other.auth).expect(200);
  await remove(me).expect(200);
  const { body } = await api.get('/api/rooms').set(other.auth).expect(200);
  expect(body.history).toMatchObject([{ id: room.id, hostUserId: null, hostName: 'Deleted user' }]);
});

test('two deletions at once, of the same account and of host and successor', async () => {
  const me = await register();
  const own = await createRoom(me);
  const twice = await Promise.all([remove(me), remove(me)]);
  expect(twice.map(r => r.status)).toContain(200);
  for (const r of twice) expect([200, 401, 403]).toContain(r.status);

  const host = await register(), next = await register(), room = await createRoom(host);
  const url = '/api/rooms/' + room.id;
  await api.post(url + '/join').set(next.auth).expect(200);
  await api.patch(url + '/members/' + next.user.id).set(host.auth).send({ role: 'moderator' }).expect(200);
  for (const r of await Promise.all([remove(host), remove(next)])) expect(r.status).toBe(200);
  expect((await db.query('SELECT 1 FROM users WHERE id=ANY($1)', [[host.user.id, next.user.id]])).rowCount).toBe(0);
  expect(await orphans(own.id, room.id)).toEqual([]);
});

test('login, refresh, join and room creation racing a deletion leave nothing behind', async () => {
  const me = await register(), owner = await register(), room = await createRoom(owner);
  const cookie = me.res.headers['set-cookie'][0].split(';')[0];
  const [deleted, , refreshed, , created] = await Promise.all([
    remove(me),
    api.post('/api/auth/login').send(me.credentials),
    api.post('/api/auth/refresh').set('Cookie', cookie).send({ timeZone: 'Asia/Tokyo' }),
    api.post('/api/rooms/' + room.id + '/join').set(me.auth),
    api.post('/api/rooms').set(me.auth).send({ title: 'Raced' }),
  ]);
  expect(deleted.status).toBe(200);
  expect(await orphans(room.id, created.body.room?.id)).toEqual([]);
  expect((await db.query('SELECT 1 FROM session_participants WHERE user_id=$1', [me.user.id])).rowCount).toBe(0);
  expect((await db.query('SELECT 1 FROM domain_events WHERE user_id=$1', [me.user.id])).rowCount).toBe(0);
  if (refreshed.status === 200)
    await api.get('/api/auth/me').set({ Authorization: 'Bearer ' + refreshed.body.accessToken }).expect(401);
});

test("another user's export is unchanged and the log holds nothing personal", async () => {
  const me = await register(), other = await register(), room = await createRoom(other);
  await api.post('/api/rooms/' + room.id + '/join').set(me.auth).expect(200);
  const own = async () => (await api.get(path + '/export').set(other.auth).expect(200)).body;
  const before = await own();
  const offset = logs().length;
  await api.get(path + '/export').set(me.auth).expect(200);
  await remove(me).expect(200);
  expect(await own()).toEqual(before);
  const text = JSON.stringify(logs().slice(offset));
  for (const value of [me.credentials.email, me.credentials.username, me.token])
    expect(text.includes(value)).toBe(false);
});

test('the export is one snapshot', async () => {
  const me = await register();
  const blocker = await db.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE activity_feed IN ACCESS EXCLUSIVE MODE');
    const response = api.get(path + '/export').set(me.auth).then(r => r);
    // The export has read its first tables and now waits for the feed.
    await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
      WHERE datname=current_database() AND wait_event_type='Lock' AND query ILIKE '%activity_feed%'`)).rowCount).toBe(1), { timeout: 15000 });
    await blocker.query(`INSERT INTO activity_feed(user_id,activity_type,entity_type,summary)
      VALUES($1,'session_studied','session','written meanwhile')`, [me.user.id]);
    await blocker.query('COMMIT');
    expect((await response).body.progress.feed).toEqual([]);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
});

test('a refused handshake leaves one connect line', async () => {
  const offset = logs().length;
  await waitFor(client('not-a-token'), 'connect_error');
  const lines = logs().slice(offset).filter(l => l.event === 'connect');
  expect(lines).toMatchObject([{ code: 'UNAUTHENTICATED', eventId: expect.any(String), socketId: expect.any(String) }]);
  expect(JSON.stringify(lines)).not.toContain('not-a-token');
});

test('an error message that looks like stack frames is not logged', () => {
  const error = new Error('bad input\n    at secret026b (x.ts:1:1)');
  expect(JSON.stringify(describeError(error))).not.toContain('secret026b');
});

test('a vote on the question of a host who started the session, left and is being deleted', async () => {
  const host = await register(), member = await register(), room = await createRoom(host);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  await api.post('/api/rooms/' + room.id + '/join').set(member.auth).expect(200);
  const tab = await connect(member.token);
  expect((await tab.emitWithAck('room:join', ids)).ok).toBe(true);
  await api.post('/api/rooms/' + room.id + '/leave').set(host.auth).send({ sessionId: ids.sessionId }).expect(200);
  const questionId = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
    VALUES($1,$2,$3,'why',false) RETURNING id`, [room.id, room.activeSessionId, host.user.id])).rows[0].id;
  const waiting = (count: number) => vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
    WHERE datname=current_database() AND wait_event_type='Lock'`)).rowCount).toBe(count), { timeout: 15000 });
  // Either side can be the deadlock's victim; a retried deletion would hide it, a sequence does not roll back.
  await db.query(`CREATE SEQUENCE attempts026b; CREATE FUNCTION attempt026b() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN PERFORM nextval('attempts026b'); RETURN OLD; END $$;
    CREATE TRIGGER attempt026b BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION attempt026b()`);
  const blocker = await db.connect();
  try {
    await blocker.query('BEGIN');
    // Holds the deletion after it has locked the questions and before it deletes the user.
    await blocker.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [host.user.id]);
    const deleted = remove(host).then(r => r);
    await waiting(1);
    const voted = tab.emitWithAck('question:vote', { ...ids, questionId, vote: true });
    await waiting(2);
    await blocker.query('COMMIT');
    expect(await voted).toEqual({ ok: true });
    expect((await deleted).status).toBe(200);
    expect((await db.query('SELECT last_value FROM attempts026b')).rows[0].last_value).toBe('1');
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    await db.query('DROP FUNCTION attempt026b() CASCADE; DROP SEQUENCE attempts026b');
  }
});

async function waitingForLock() {
  await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
    WHERE datname=current_database() AND wait_event_type='Lock'`)).rowCount).toBeGreaterThan(0));
}

test.each(['room', 'event'])('deletion rechecks a late %s after the user advisory lock', async kind => {
  const who = await register(), id = who.user.id;
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [id]);
    const deletion = remove(who).then(r => r);
    await waitingForLock();
    const room = kind === 'room' ? await createRoom(who) : undefined;
    if (!room) await lock.query("INSERT INTO domain_events(type,user_id,payload) VALUES('session.left',$1,'{}')", [id]);
    await lock.query('COMMIT');
    expect((await deletion).status).toBe(200);
    if (room) expect(await orphans(room.id)).toEqual([]);
    expect((await db.query('SELECT 1 FROM domain_events WHERE user_id=$1', [id])).rows).toEqual([]);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
});

test.each(['join','report','create'])('%s after authentication loses to account deletion without an error log', async kind => {
  const who = await register(), owner = await register(), room = await createRoom(owner);
  const lock = await db.connect(), offset = logs().length;
  try {
    await lock.query('BEGIN');
    await lock.query('DELETE FROM users WHERE id=$1', [who.user.id]);
    const response = (kind === 'join' ? api.post('/api/rooms/' + room.id + '/join') :
      kind === 'create' ? api.post('/api/rooms').send({ title: 'Race' }) :
        api.post('/api/reports').send({ roomId: room.id, targetType: 'user', targetId: owner.user.id, reason: 'test' }))
      .set(who.auth).then(r => r);
    await waitingForLock();
    await lock.query('COMMIT');
    expect((await response).status).toBe(401);
    expect(logs().slice(offset).filter(l => l.level >= 50)).toEqual([]);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
});

test('a time zone sent with a refresh while the account is being deleted leaves no event', async () => {
  const me = await register();
  const cookie = me.res.headers['set-cookie'][0].split(';')[0];
  const waiting = async () => (await db.query(`SELECT 1 FROM pg_stat_activity
    WHERE datname=current_database() AND wait_event_type='Lock'`)).rowCount!;
  // Holds the deletion after it has forgotten the events and before the user is gone.
  await db.query(`CREATE FUNCTION hold026b() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN PERFORM pg_advisory_xact_lock(26002); RETURN OLD; END $$;
    CREATE TRIGGER hold026b BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION hold026b()`);
  const blocker = await db.connect();
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT pg_advisory_xact_lock(26002)');
    const deleted = remove(me).then(r => r);
    await vi.waitFor(async () => expect(await waiting()).toBe(1), { timeout: 15000 });
    let answered = false;
    const refreshed = api.post('/api/auth/refresh').set('Cookie', cookie).send({ timeZone: 'Asia/Tokyo' })
      .then(r => { answered = true; return r; });
    // Either the refresh is through already, or it waits for the deletion.
    await vi.waitFor(async () => expect(answered || await waiting() === 2).toBe(true), { timeout: 15000 });
    await blocker.query('COMMIT');
    expect((await deleted).status).toBe(200);
    await refreshed;
    expect((await db.query('SELECT 1 FROM domain_events WHERE user_id=$1', [me.user.id])).rowCount).toBe(0);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
    await db.query('DROP FUNCTION hold026b() CASCADE');
  }
});
