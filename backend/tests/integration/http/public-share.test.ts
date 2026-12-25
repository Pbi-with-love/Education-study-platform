import { beforeEach, expect, test } from 'vitest';
import request, { type Response } from 'supertest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { logs, restart } from '../../helpers/boot.ts';

type Account = Awaited<ReturnType<typeof register>>;
const numbers = { showName: true, badges: [] as string[], studyMinutes: true, focusMinutes: true, streakDays: true };
const make = async (who: Account, body: object = numbers) =>
  (await api.post('/api/users/shares').set(who.auth).send(body).expect(201)).body.link;
const open = (code: string) => api.get('/api/shares/' + code);
const headers = (res: Response) => {
  expect(res.headers).toMatchObject({
    'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer',
  });
  expect(res.headers['set-cookie']).toBeUndefined();
};
async function snapshot() {
  const { rows } = await db.query(
    "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  const result: Record<string, string[]> = {};
  for (const { name } of rows)
    result[name] = (await db.query('SELECT to_jsonb(t)::text AS line FROM ' + name + ' t ORDER BY 1'))
      .rows.map((r) => r.line);
  return result;
}
async function fresh() {
  const { config } = await import('../../../src/platform/config.ts');
  const { createContainer } = await import('../../../src/main/container.ts');
  return createContainer(config, { write() {} });
}

// Also empties the limiter of the running server.
beforeEach(restart);

test('signed out, signed in, with a broken token or a cookie: the same bytes', async () => {
  const who = await register();
  const { code } = await make(who);
  const plain = await open(code).expect(200);
  headers(plain);
  for (const sent of [who.auth, { Authorization: 'Bearer broken' }, { Cookie: 'refreshToken=broken' }] as const) {
    const res = await open(code).set(sent).expect(200);
    expect(res.text).toBe(plain.text);
    headers(res);
  }
});

test('unknown, malformed, taken back and deleted account: the same 404', async () => {
  const who = await register(), gone = await register();
  const taken = (await make(who)).code;
  const deleted = (await make(gone)).code;
  await api.delete('/api/users/shares/' + taken).set(who.auth).expect(200);
  await open(deleted).expect(200);
  await api.delete('/api/users/me').set(gone.auth).send({ password: 'password' }).expect(200);
  const unknown = await open('A'.repeat(22)).expect(404);
  expect(unknown.body).toEqual({ ok: false, code: 'SHARE_NOT_FOUND', message: 'This link does not work.' });
  for (const code of ['abc', 'A'.repeat(23), '%00'.repeat(22), '%E0%A4%A', taken, deleted]) {
    const res = await open(code);
    expect(res.status, code).toBe(404);
    expect(res.text, code).toBe(unknown.text);
    headers(res);
  }
  headers(unknown);
  expect((await db.query('SELECT 1 FROM share_links WHERE code = ANY($1)', [[taken, deleted]])).rowCount).toBe(0);
});

test('the 61st request of a minute is 429, without asking the database; another IP goes on', async () => {
  const { code } = await make(await register());
  const container = await fresh();
  container.app.set('trust proxy', true);
  const from = (ip: string, wanted = code) =>
    request(container.app).get('/api/shares/' + wanted).set('X-Forwarded-For', ip);
  let closed = false;
  try {
    for (let i = 0; i < 30; i++) await from('10.0.0.1').expect(200);
    for (let i = 0; i < 30; i++) await from('10.0.0.1', 'nope').expect(404);
    await from('10.0.0.2').expect(200);
    await container.closeStores();
    closed = true;
    const limited = await from('10.0.0.1').expect(429);
    expect(limited.body).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
    headers(limited);
  } finally {
    if (!closed) await container.closeStores();
  }
});

test('a scan of the answer finds nothing but what was ticked', async () => {
  const mark = 'zz' + crypto.randomUUID().slice(0, 8);
  const who = await register(), other = await register();
  const room = await createRoom(who, mark + 'topic', { title: mark + 'room', description: mark + 'about' });
  await api.post('/api/rooms/' + room.id + '/join').set(other.auth).expect(200);
  await db.query('UPDATE user_profiles SET bio=$2,headline=$3 WHERE user_id=$1',
    [who.user.id, mark + 'bio', mark + 'headline']);
  await db.query('INSERT INTO session_goals(session_id,user_id,position,body) VALUES($1,$2,1,$3)',
    [room.activeSessionId, who.user.id, mark + 'goal']);
  await db.query('INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous) VALUES($1,$2,$3,$4,false)',
    [room.id, room.activeSessionId, who.user.id, mark + 'question']);
  await db.query('INSERT INTO room_messages(room_id,session_id,sender_user_id,body) VALUES($1,$2,$3,$4)',
    [room.id, room.activeSessionId, who.user.id, mark + 'message']);
  await db.query(`INSERT INTO achievements(code,name,description,rarity,condition_type,condition_value)
    VALUES('first_room','First Step','Joined your first study room','common','rooms',1) ON CONFLICT DO NOTHING`);
  await db.query(`INSERT INTO user_achievements(user_id,achievement_id)
    SELECT $1,id FROM achievements WHERE code='first_room' ON CONFLICT DO NOTHING`, [who.user.id]);
  const ids = (await db.query(
    `SELECT id FROM study_rooms WHERE id=$1 UNION SELECT id FROM room_sessions WHERE room_id=$1
     UNION SELECT id FROM questions WHERE room_id=$1 UNION SELECT id FROM session_goals WHERE session_id=$2
     UNION SELECT id FROM achievements`, [room.id, room.activeSessionId])).rows.map((r) => r.id);

  const all = await make(who, { ...numbers, badges: ['first_room'] });
  const res = await open(all.code).expect(200);
  expect(Object.keys(res.body).sort()).toEqual(['ok', 'share']);
  expect(Object.keys(res.body.share).sort())
    .toEqual(['asOf', 'badges', 'focusMinutes', 'name', 'streakDays', 'studyMinutes']);
  expect(Object.keys(res.body.share.badges[0]).sort()).toEqual(['description', 'name', 'rarity']);
  for (const secret of [mark, who.user.id, other.user.id, who.user.username, other.user.username,
    who.credentials.email, 'example.test', 'dicebear', 'earned', all.code, ...ids])
    expect(res.text.includes(secret), secret).toBe(false);

  const bare = (await open((await make(who, { showName: false, badges: ['first_room'], studyMinutes: false,
    focusMinutes: false, streakDays: false })).code).expect(200)).body.share;
  expect(bare).toMatchObject({ name: null, studyMinutes: null, focusMinutes: null, streakDays: null });
});

test('a visit writes nothing, and the log holds neither the code nor the address', async () => {
  const who = await register();
  const { code } = await make(who);
  const before = await snapshot();
  const offset = logs().length;
  await open(code).expect(200);
  await open('B'.repeat(22)).expect(404);
  expect(await snapshot()).toEqual(before);
  await expect.poll(() => logs().slice(offset).map((line) => line.route))
    .toEqual(['/api/shares/:code', '/api/shares/:code']);
  const written = JSON.stringify(logs().slice(offset));
  for (const secret of [code, 'B'.repeat(22), '127.0.0.1']) expect(written).not.toContain(secret);
});

test('every other /api route still needs a token', async () => {
  for (const path of ['/api/rooms', '/api/sessions/x/summary', '/api/users/metrics', '/api/users/shares',
    '/api/users/profile', '/api/topics', '/api/reports', '/api/invites/x'])
    expect((await api.get(path)).status, path).toBe(401);
});
