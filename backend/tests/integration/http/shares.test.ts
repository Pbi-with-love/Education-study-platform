import { beforeEach, expect, test } from 'vitest';
import { createShareSchema, shareSchema } from '@nexus/contracts';
import { api, createRoom, db, iso, register } from '../../helpers/fixtures.ts';
import { restart } from '../../helpers/boot.ts';
import { drain } from '../../helpers/events.ts';
import { dayIn, noonZone } from '../../helpers/clock.ts';

type Account = Awaited<ReturnType<typeof register>>;
const path = '/api/users/shares';
const nothing = { showName: false, badges: [] as string[], studyMinutes: false, focusMinutes: false, streakDays: false };
const everything = { showName: true, badges: ['first_room'], studyMinutes: true, focusMinutes: true, streakDays: true };
const make = (who: Account, body: object) => api.post(path).set(who.auth).send(body);
const made = async (who: Account, body: object) => (await make(who, body).expect(201)).body.link;
const list = async (who: Account) => (await api.get(path).set(who.auth).expect(200)).body.shares;
const visit = async (code: string) => (await api.get('/api/shares/' + code).expect(200)).body.share;
const stored = async (who: Account) =>
  (await db.query('SELECT * FROM share_links WHERE user_id=$1 ORDER BY created_at', [who.user.id])).rows;
const badge = (who: Account, code: string) => db.query(
  'INSERT INTO user_achievements(user_id,achievement_id) SELECT $1,id FROM achievements WHERE code=$2',
  [who.user.id, code]);

beforeEach(restart);

// A member who joined, sat through a 20 minute focus and left after 30 minutes.
async function studied() {
  const zone = noonZone();
  const who = await register();
  await db.query('UPDATE user_profiles SET timezone=$2 WHERE user_id=$1', [who.user.id, zone]);
  const room = await createRoom(who);
  await db.query(
    `UPDATE session_participants SET joined_at=clock_timestamp()-interval '30 minutes',
       last_seen_at=clock_timestamp() WHERE session_id=$1`, [room.activeSessionId]);
  await db.query(
    `WITH cycle AS (
       INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,ends_at,ended_at,sync_status)
       SELECT $1,$2,'focus',20,clock_timestamp()-interval '25 minutes',clock_timestamp()-interval '5 minutes',
         clock_timestamp()-interval '5 minutes','completed'
       RETURNING id, started_at, ended_at
     )
     INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) SELECT id,started_at,ended_at FROM cycle`,
    [room.id, room.activeSessionId]);
  await api.post('/api/rooms/' + room.id + '/leave').set(who.auth)
    .send({ roomId: room.id, sessionId: room.activeSessionId }).expect(200);
  await drain();
  return who;
}
// Holds the lock of one user until `after` has run, while the requests queue up behind it.
async function behindLock<T>(who: Account, requests: (() => PromiseLike<T>)[], after = async () => {}) {
  const holder = await db.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [who.user.id]);
    const sent = requests.map((request) => request().then((res) => res));
    for (let i = 0; i < 2000; i++) {
      const waiting = await db.query(`SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted
        AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`);
      if (waiting.rowCount === requests.length) break;
    }
    await after();
    await holder.query('COMMIT');
    return await Promise.all(sent);
  } finally {
    holder.release(true);
  }
}

test('a link with one badge shows that badge and nothing else', async () => {
  const who = await studied();
  const before = dayIn('UTC');
  const res = await make(who, { ...nothing, badges: ['first_room'] }).expect(201);
  const { link } = res.body;
  expect(res.body).toEqual({ ok: true, link: { code: link.code, createdAt: iso, share: {
    name: null, badges: [{ name: 'First Step', description: 'Joined your first study room', rarity: 'common' }],
    studyMinutes: null, focusMinutes: null, streakDays: null, asOf: link.share.asOf,
  } } });
  expect(link.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(Buffer.from(link.code, 'base64url')).toHaveLength(16);
  expect([before, dayIn('UTC')]).toContain(link.share.asOf);
  expect(shareSchema.parse(link.share)).toEqual(link.share);
});

test('everything ticked gives the exact numbers of the metrics at that moment', async () => {
  const who = await studied();
  const metrics = (await api.get('/api/users/metrics').set(who.auth).expect(200)).body;
  expect(metrics).toMatchObject({ totalMinutes: 30, focusMinutes: 20, currentStreak: 1 });
  const { share } = await made(who, everything);
  expect(share).toMatchObject({ name: 'Ada', studyMinutes: 30, focusMinutes: 20, streakDays: 1 });
  expect(share.badges).toHaveLength(1);
});

test.each([
  ['studyMinutes', 30], ['focusMinutes', 20], ['streakDays', 1],
] as const)('%s alone', async (field, value) => {
  const who = await studied();
  const { share } = await made(who, { ...nothing, [field]: true });
  expect(share).toEqual({ name: null, badges: [], studyMinutes: null, focusMinutes: null, streakDays: null,
    asOf: share.asOf, [field]: value });
});

test('a ticked number that is zero is 0, not null', async () => {
  const { share } = await made(await register(), { ...nothing, studyMinutes: true, streakDays: true });
  expect(share).toMatchObject({ studyMinutes: 0, focusMinutes: null, streakDays: 0 });
});

test('badges keep the order in which they were ticked', async () => {
  const who = await studied();
  await badge(who, 'streak_3');
  for (const badges of [['streak_3', 'first_room'], ['first_room', 'streak_3']]) {
    const { share } = await made(who, { ...nothing, badges });
    expect(share.badges.map((b: { name: string }) => b.name))
      .toEqual(badges.map((code) => code === 'streak_3' ? 'On a Roll' : 'First Step'));
  }
});

const without = (field: keyof typeof everything) =>
  Object.fromEntries(Object.entries(everything).filter(([key]) => key !== field));
test.each([
  ['nothing ticked', nothing],
  ['a name alone', { ...nothing, showName: true }],
  ['an unknown badge', { ...everything, badges: ['nope'] }],
  ['a badge not earned', { ...everything, badges: ['first_room', 'ten_rooms'] }],
  ['a repeated badge', { ...everything, badges: ['first_room', 'first_room'] }],
  ['badges not a list', { ...everything, badges: 'first_room' }],
  ['a number from the client', { ...everything, studyMinutes: 500 }],
  ['a further field', { ...everything, name: 'x' }],
  ['no showName', without('showName')], ['no badges', without('badges')],
  ['no studyMinutes', without('studyMinutes')], ['no focusMinutes', without('focusMinutes')],
  ['no streakDays', without('streakDays')],
  ['an empty body', {}],
])('400 and nothing made: %s', async (_, body) => {
  const who = await studied();
  const res = await make(who, body).expect(400);
  expect(res.body).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  expect(await stored(who)).toEqual([]);
});

test('the body schema accepts what the owner may send', () => {
  expect(createShareSchema.parse(everything)).toEqual(everything);
});

test('the 11th link is SHARE_LIMIT, and taking one back frees a place', async () => {
  const who = await register();
  const body = { ...nothing, studyMinutes: true };
  const codes: string[] = [];
  for (let i = 0; i < 10; i++) codes.push((await made(who, body)).code);
  expect(new Set(codes).size).toBe(10);
  expect((await make(who, body).expect(409)).body).toMatchObject({ ok: false, code: 'SHARE_LIMIT' });
  expect((await list(who)).map((link: { code: string }) => link.code)).toEqual(codes.toReversed());
  await api.delete(path + '/' + codes[0]).set(who.auth).expect(200);
  await made(who, body);
});

test('two requests at once with nine links: one is made', async () => {
  const who = await register();
  const body = { ...nothing, studyMinutes: true };
  for (let i = 0; i < 9; i++) await made(who, body);
  const answers = await behindLock(who, [() => make(who, body), () => make(who, body)]);
  expect(answers.map((res) => res.status).sort()).toEqual([201, 409]);
  expect(await stored(who)).toHaveLength(10);
});

test('an account deleted while the request waits gets 401 and no link', async () => {
  const who = await register();
  const [res] = await behindLock(who, [() => make(who, { ...nothing, studyMinutes: true })],
    async () => { await db.query('DELETE FROM users WHERE id=$1', [who.user.id]); });
  expect(res.status, res.text).toBe(401);
  expect(await stored(who)).toEqual([]);
});

test('the list holds what a visitor gets, newest first, and only my links', async () => {
  const who = await studied(), other = await register();
  expect(await list(who)).toEqual([]);
  const first = await made(who, everything);
  const second = await made(who, { ...nothing, focusMinutes: true });
  await made(other, { ...nothing, studyMinutes: true });
  const shares = await list(who);
  expect(shares).toEqual([second, first]);
  for (const link of shares) expect(await visit(link.code)).toEqual(link.share);
});

test('taking back erases the row; repeated, unknown and foreign codes answer 200 too', async () => {
  const who = await register(), other = await register();
  const mine = await made(who, { ...nothing, studyMinutes: true });
  const theirs = await made(other, { ...nothing, studyMinutes: true });
  for (const code of [mine.code, mine.code, 'x'.repeat(22), theirs.code, 'short', '%00'])
    expect((await api.delete(path + '/' + code).set(who.auth).expect(200)).body).toEqual({ ok: true });
  expect(await stored(who)).toEqual([]);
  await api.get('/api/shares/' + mine.code).expect(404);
  await visit(theirs.code);
});

test('more study and a new badge leave the link as it was', async () => {
  const who = await studied();
  const link = await made(who, everything);
  await badge(who, 'streak_3');
  await db.query('UPDATE session_participants SET joined_at=joined_at-interval \'20 minutes\' WHERE user_id=$1',
    [who.user.id]);
  const metrics = (await api.get('/api/users/metrics').set(who.auth).expect(200)).body;
  expect(metrics.totalMinutes).toBeGreaterThan(30);
  expect(await visit(link.code)).toEqual(link.share);
});

test('the name is the display name of today, and never the username', async () => {
  const who = await register();
  const link = await made(who, { ...nothing, showName: true, studyMinutes: true });
  const hidden = await made(who, { ...nothing, studyMinutes: true });
  const rename = (name: string) =>
    db.query('UPDATE user_profiles SET display_name=$2 WHERE user_id=$1', [who.user.id, name]);
  await rename('Grace');
  expect((await visit(link.code)).name).toBe('Grace');
  expect((await list(who))[1].share.name).toBe('Grace');
  expect((await visit(hidden.code)).name).toBeNull();
  for (const name of ['', who.user.username]) {
    await rename(name);
    expect((await visit(link.code)).name, name).toBeNull();
  }
});

test('registered without a display name: null', async () => {
  const email = 'secret' + crypto.randomUUID().slice(0, 8) + '@example.test';
  const res = await api.post('/api/auth/register').send({ email, password: 'password' }).expect(201);
  const who = { auth: { Authorization: 'Bearer ' + res.body.accessToken } } as Account;
  const link = await made(who, { ...nothing, showName: true, studyMinutes: true });
  expect(link.share.name).toBeNull();
  expect((await visit(link.code)).name).toBeNull();
});

test('a rebuild of the progress does not touch links', async () => {
  const who = await studied();
  const link = await made(who, everything);
  const before = await stored(who);
  const { config } = await import('../../../src/platform/config.ts');
  const { createContainer } = await import('../../../src/main/container.ts');
  const container = createContainer(config, { write() {} });
  try {
    await container.rebuildProgress();
  } finally {
    await container.closeStores();
  }
  expect(await stored(who)).toEqual(before);
  expect(await visit(link.code)).toEqual(link.share);
});

test('the export holds every link with its code, choice, numbers and time', async () => {
  const who = await studied();
  const link = await made(who, { ...everything, focusMinutes: false });
  const { body } = await api.get('/api/users/me/export').set(who.auth).expect(200);
  expect(body.progress.shares).toEqual([{ code: link.code, showName: true, badges: ['first_room'],
    studyMinutes: 30, focusMinutes: null, streakDays: 1, createdAt: link.createdAt }]);
});

test('the owner routes need a token', async () => {
  await api.get(path).expect(401);
  await api.post(path).send(everything).expect(401);
  await api.delete(path + '/' + 'x'.repeat(22)).expect(401);
});

// An account made with email and password only: its stored name comes from the email.
async function unnamed() {
  const local = 'secret' + crypto.randomUUID().slice(0, 8);
  const res = await api.post('/api/auth/register').send({ email: local + '@example.test', password: 'password' })
    .expect(201);
  return { local, who: { auth: { Authorization: 'Bearer ' + res.body.accessToken } } as Account };
}
const update = async (who: Account, body: object) =>
  (await api.put('/api/users/profile').set(who.auth).send(body).expect(200)).body.user;
const newName = () => 'n' + crypto.randomUUID().slice(0, 8);

test('a changed username takes the name made from the email with it', async () => {
  const { local, who } = await unnamed();
  const username = newName();
  expect(await update(who, { username })).toMatchObject({ username, displayName: username });
  const link = await made(who, { ...nothing, showName: true, studyMinutes: true });
  expect(link.share.name).toBeNull();
  const res = await api.get('/api/shares/' + link.code).expect(200);
  expect(res.body.share.name).toBeNull();
  expect(res.text).not.toContain(local);
});

test('a chosen display name stays when the username changes', async () => {
  const who = await register();
  expect(await update(who, { username: newName() })).toMatchObject({ displayName: 'Ada' });
});

test('username and display name in one request: the given name wins', async () => {
  const { who } = await unnamed();
  expect(await update(who, { username: newName(), displayName: 'Grace' })).toMatchObject({ displayName: 'Grace' });
});

test('the edit form sends the old name along with a new username: an existing link still shows none', async () => {
  const { local, who } = await unnamed();
  const link = await made(who, { ...nothing, showName: true, studyMinutes: true });
  const old = (await api.get('/api/users/profile').set(who.auth).expect(200)).body.user;
  const username = newName();
  expect(await update(who, { displayName: old.displayName, username, headline: '', bio: '' }))
    .toMatchObject({ username, displayName: username });
  const res = await api.get('/api/shares/' + link.code).expect(200);
  expect(res.body.share.name).toBeNull();
  expect(res.text).not.toContain(local);
});
