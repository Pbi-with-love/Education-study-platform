import { expect, test, vi } from 'vitest';
import { logs } from '../../helpers/boot.ts';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';
import { client, waitFor } from '../../helpers/socket.ts';
import { describeError } from '../../../src/platform/logger.ts';

const path = '/api/users/me';
const remove = (who: Awaited<ReturnType<typeof register>>) => api.delete(path).set(who.auth).send({ password: 'password' });

async function orphans() {
  return (await db.query("SELECT id FROM study_rooms WHERE status='active' AND host_user_id IS NULL")).rows;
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
  await createRoom(me);
  const twice = await Promise.all([remove(me), remove(me)]);
  expect(twice.map(r => r.status)).toContain(200);
  for (const r of twice) expect([200, 401, 403]).toContain(r.status);

  const host = await register(), next = await register(), room = await createRoom(host);
  const url = '/api/rooms/' + room.id;
  await api.post(url + '/join').set(next.auth).expect(200);
  await api.patch(url + '/members/' + next.user.id).set(host.auth).send({ role: 'moderator' }).expect(200);
  for (const r of await Promise.all([remove(host), remove(next)])) expect(r.status).toBe(200);
  expect((await db.query('SELECT 1 FROM users WHERE id=ANY($1)', [[host.user.id, next.user.id]])).rowCount).toBe(0);
  expect(await orphans()).toEqual([]);
});

test('login, refresh, join and room creation racing a deletion leave nothing behind', async () => {
  const me = await register(), owner = await register(), room = await createRoom(owner);
  const cookie = me.res.headers['set-cookie'][0].split(';')[0];
  const [deleted, , refreshed] = await Promise.all([
    remove(me),
    api.post('/api/auth/login').send(me.credentials),
    api.post('/api/auth/refresh').set('Cookie', cookie).send({ timeZone: 'Asia/Tokyo' }),
    api.post('/api/rooms/' + room.id + '/join').set(me.auth),
    api.post('/api/rooms').set(me.auth).send({ title: 'Raced' }),
  ]);
  expect(deleted.status).toBe(200);
  expect(await orphans()).toEqual([]);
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
