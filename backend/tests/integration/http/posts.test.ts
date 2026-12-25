import { expect, test } from 'vitest';
import { api, db, iso, register, str } from '../../helpers/fixtures.ts';
import { consent, mine, noCode, pinned, say } from '../../helpers/notes.ts';
import {
  agree, create, edit, erase, get, list, listed, made, mark, old, posts, queries, read, setup, statusOf, unmark,
} from '../../helpers/posts.ts';

const state = async (...userIds: string[]) => ({
  posts: (await db.query('SELECT * FROM posts WHERE author_user_id=ANY($1) ORDER BY id', [userIds])).rows,
  notes: (await db.query('SELECT * FROM notes WHERE owner_user_id=ANY($1) ORDER BY id', [userIds])).rows,
  events: (await db.query('SELECT id FROM domain_events WHERE user_id=ANY($1) ORDER BY id', [userIds])).rows,
});

test('make and read a post, as its author and as a stranger', async () => {
  const s = await setup();
  const res = await create(s.author, { title: ' A title ', body: ' The text ', noteIds: [s.theirs, s.own] }).expect(201);
  const post = res.body.post;
  const person = { userId: s.author.user.id, username: s.author.user.username, displayName: 'Ada', avatarUrl: str };
  const quote = { id: s.own, body: expect.stringContaining('my own words'), saidAt: iso,
    contributor: { userId: s.author.user.id, displayName: 'Ada', avatarUrl: str }, pinnedBy: person };
  const base = { id: str, title: 'A title', body: 'The text', version: 1, author: person, publishedAt: iso,
    editedAt: null, quotes: [quote], helpfulCount: 0, isMarked: false, isCovered: false };
  expect(post).toEqual({ ...base, notes: expect.any(Array), canMark: false });
  // In the order in which the messages were written.
  expect(post.notes.map((n: { id: string; publicStatus: string }) => [n.id, n.publicStatus]))
    .toEqual([[s.own, 'agreed'], [s.theirs, 'asked']]);
  expect(post.notes[0].post).toEqual({ id: post.id, title: 'A title' });
  expect(await read(s.author, post.id)).toEqual(post);
  expect(await read(s.reader, post.id)).toEqual({ ...base, notes: null, canMark: true });
  expect(await read(s.other, post.id)).toEqual({ ...base, notes: null, canMark: false });
});

test('every refusal of a new post changes nothing', async () => {
  const s = await setup();
  const good = { title: 't', body: 'b', noteIds: [s.own] };
  const declined = await s.pinOf(s.other);
  await api.patch('/api/notes/' + declined).set(s.author.auth).send({ public: true }).expect(200);
  await consent(s.other, declined, false).expect(200);
  const leaver = await register();
  const orphan = await s.pinOf(leaver);
  await api.delete('/api/users/me').set(leaver.auth).send({ password: 'password' }).expect(200);
  const taken = await s.pinOf(s.other);
  await made(s.author, [taken]);
  const gone = await s.pinOf(s.other);
  await db.query('UPDATE room_messages SET deleted_at=clock_timestamp() WHERE id=(SELECT message_id FROM notes WHERE id=$1)', [gone]);
  const notMine = await pinned(s.reader, await say(s.roomId, s.other));
  const before = await state(s.author.user.id, s.other.user.id, s.reader.user.id);
  for (const bad of [{ title: '' }, { title: '   ' }, { title: 'x'.repeat(121) }, { body: '' }, { body: 'x'.repeat(10001) },
    { noteIds: [] }, { noteIds: Array.from({ length: 11 }, () => crypto.randomUUID()) }, { noteIds: [s.own, s.own] },
    { noteIds: ['x'] }, { title: undefined }, { extra: 1 }])
    await noCode(create(s.author, { ...good, ...bad }), 400, 'INVALID_INPUT');
  for (const id of [notMine, gone, crypto.randomUUID()])
    await noCode(create(s.author, { ...good, noteIds: [s.theirs, id] }), 404, 'NOTE_NOT_FOUND');
  for (const id of [declined, orphan, taken])
    await noCode(create(s.author, { ...good, noteIds: [s.theirs, id] }), 409, 'INVALID_STATE');
  expect(await state(s.author.user.id, s.other.user.id, s.reader.user.id)).toEqual(before);
});

test('limits of length are inclusive; markup comes back as sent', async () => {
  const s = await setup();
  const title = 'é'.repeat(120), body = '<script>alert(1)</script>\n\n**bold** [x](javascript:y) ' + 'x'.repeat(9900);
  const post = await made(s.author, [s.own], { title, body: '  ' + body + '  ' });
  expect([post.title, post.body]).toEqual([title, body]);
  expect((await read(s.reader, post.id)).body).toBe(body);
  const ten = [];
  for (let i = 0; i < 10; i++) ten.push(await s.pinOf(s.author));
  expect((await made(s.author, ten)).quotes).toHaveLength(10);
});

test('change: version, the set of notes, and nothing for the same text', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own, s.theirs]);
  await agree(s.other, s.theirs, 1).expect(200);
  const same = (await edit(s.author, post.id, { title: ' Title ', body: 'Body', noteIds: [s.theirs, s.own] }).expect(200)).body.post;
  expect(same).toMatchObject({ version: 1, editedAt: null });
  expect((await statusOf(s.theirs)).s).toBe('agreed');

  const added = await s.pinOf(s.other);
  const set = (await edit(s.author, post.id, { noteIds: [s.own, added] }).expect(200)).body.post;
  expect(set).toMatchObject({ version: 1, editedAt: null });
  expect(set.notes.map((n: { id: string }) => n.id)).toEqual([s.own, added]);
  expect(await statusOf(s.theirs)).toEqual({ s: 'none', p: null });
  expect(await statusOf(added)).toEqual({ s: 'asked', p: post.id });

  const changed = (await edit(s.author, post.id, { title: 'New' }).expect(200)).body.post;
  expect(changed).toMatchObject({ title: 'New', body: 'Body', version: 2, editedAt: iso });
  expect((await statusOf(s.own)).s).toBe('agreed');
  expect((await edit(s.author, post.id, { body: 'Other' }).expect(200)).body.post.version).toBe(3);

  // A note that said no may stay, and keeps its "no" when it leaves.
  await consent(s.other, added, false).expect(200);
  await edit(s.author, post.id, { noteIds: [s.own, added] }).expect(200);
  await edit(s.author, post.id, { noteIds: [s.own] }).expect(200);
  expect(await statusOf(added)).toEqual({ s: 'declined', p: null });
  await noCode(edit(s.author, post.id, { noteIds: [s.own, added] }), 409, 'INVALID_STATE');
});

test('a refused change changes nothing; only the author changes or deletes', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own]);
  const elsewhere = await s.pinOf(s.author);
  await made(s.author, [elsewhere]);
  const before = await state(s.author.user.id);
  await noCode(edit(s.author, post.id, { title: 'n', noteIds: [s.own, elsewhere] }), 409, 'INVALID_STATE');
  await noCode(edit(s.author, post.id, { title: 'n', noteIds: [s.own, crypto.randomUUID()] }), 404, 'NOTE_NOT_FOUND');
  for (const bad of [{}, { title: '' }, { noteIds: [] }, { version: 3 }])
    await noCode(edit(s.author, post.id, bad), 400, 'INVALID_INPUT');
  await noCode(edit(s.reader, post.id, { title: 'n' }), 403, 'NOT_YOUR_POST');
  await noCode(erase(s.reader, post.id), 403, 'NOT_YOUR_POST');
  await noCode(edit(s.author, crypto.randomUUID(), { title: 'n' }), 404, 'POST_NOT_FOUND');
  await noCode(erase(s.author, crypto.randomUUID()), 404, 'POST_NOT_FOUND');
  await noCode(get(s.author, crypto.randomUUID()), 404, 'POST_NOT_FOUND');
  await noCode(get(s.author, 'x'), 400, 'INVALID_INPUT');
  expect(await state(s.author.user.id)).toEqual(before);
});

test('delete erases post and marks; the notes stay and are not public', async () => {
  const s = await setup();
  const no = await s.pinOf(s.other);
  const post = await made(s.author, [s.own, s.theirs, no]);
  await agree(s.other, s.theirs, 1).expect(200);
  await consent(s.other, no, false).expect(200);
  await old(s.reader);
  await mark(s.reader, post.id).expect(200);
  expect((await erase(s.author, post.id).expect(200)).body).toEqual({ ok: true });
  await noCode(get(s.author, post.id), 404, 'POST_NOT_FOUND');
  expect((await db.query('SELECT 1 FROM post_marks WHERE post_id=$1', [post.id])).rowCount).toBe(0);
  for (const [id, expected] of [[s.own, 'none'], [s.theirs, 'none'], [no, 'declined']])
    expect(await statusOf(id)).toEqual({ s: expected, p: null });
  expect((await mine(s.author)).map((n: { post: unknown }) => n.post)).toEqual([null, null, null]);
});

test('the sixth post and the 21st change of a day are refused', async () => {
  const s = await setup();
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push((await made(s.author, [await s.pinOf(s.author)])).id);
  await noCode(create(s.author, { title: 't', body: 'b', noteIds: [s.theirs] }), 429, 'RATE_LIMITED');
  expect(await statusOf(s.theirs)).toEqual({ s: 'none', p: null });
  for (let i = 0; i < 20; i++) await edit(s.author, ids[0], { title: 'n' + i }).expect(200);
  await noCode(edit(s.author, ids[0], { title: 'last' }), 429, 'RATE_LIMITED');
  expect((await read(s.author, ids[0])).title).toBe('n19');
  // The same text is no change.
  await edit(s.author, ids[0], { title: 'n19' }).expect(200);
});

const seed = async (authorId: string, n: number, title = 'seed') => (await db.query<{ id: string }>(
  `INSERT INTO posts(author_user_id,title,body,published_at)
   SELECT $1,$3,repeat('é',400),date_trunc('second',statement_timestamp()) FROM generate_series(1,$2) RETURNING id`,
  [authorId, n, title])).rows.map(r => r.id);

test('pages of 20 over 45 posts with equal times, mine, and the excerpt', async () => {
  const me = await register(), other = await register();
  const ids = await seed(me.user.id, 45);
  const [foreign] = await seed(other.user.id, 1);
  const seen: string[] = [];
  let before = '';
  for (const size of [20, 20, 5]) {
    const page = await list(me, '?mine=true' + before);
    expect(page.posts).toHaveLength(size);
    seen.push(...page.posts.map(p => p.id));
    before = '&before=' + page.nextCursor;
    expect(page.nextCursor === null).toBe(size === 5);
  }
  expect(seen).toEqual([...ids].sort().reverse());
  expect((await list(me, '?mine=true')).posts[0]).toEqual({ id: str, title: 'seed', excerpt: 'é'.repeat(300),
    author: expect.objectContaining({ userId: me.user.id }), publishedAt: iso, editedAt: null, helpfulCount: 0,
    isCovered: false });
  expect(await listed(me, [...ids, foreign])).toHaveLength(46);
  for (const bad of ['?before=x', '?mine=x', '?page=2'])
    await noCode(api.get(posts + bad).set(me.auth), 400, 'INVALID_INPUT');
});

test('the number of queries does not grow with the page or the quotes', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own]);
  const small = [await queries(() => read(s.author, post.id)), await queries(() => read(s.reader, post.id))];
  const notes = [s.own];
  for (let i = 0; i < 9; i++) notes.push(await s.pinOf(i % 2 ? s.other : s.author));
  await edit(s.author, post.id, { noteIds: notes }).expect(200);
  for (const id of notes) await api.patch('/api/notes/' + id).set(s.author.auth).send({ public: true });
  expect([await queries(() => read(s.author, post.id)), await queries(() => read(s.reader, post.id))]).toEqual(small);
  const me = await register();
  await seed(me.user.id, 2);
  const two = await queries(() => list(me, '?mine=true'));
  await seed(me.user.id, 18);
  expect(two).toBeGreaterThan(0);
  expect(await queries(() => list(me, '?mine=true'))).toBe(two);
});

test('every endpoint needs an account', async () => {
  const id = crypto.randomUUID();
  for (const [method, path] of [['get', ''], ['get', '/notable'], ['post', ''], ['get', '/' + id], ['patch', '/' + id],
    ['delete', '/' + id], ['put', '/' + id + '/helpful'], ['delete', '/' + id + '/helpful']] as const)
    await noCode(api[method](posts + path), 401, 'UNAUTHENTICATED');
});

test('a suspended author shows nothing; a suspended contributor is not visible as such', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own, s.theirs]);
  await agree(s.other, s.theirs, 1).expect(200);
  const suspend = (id: string, status: string) => db.query('UPDATE users SET status=$2 WHERE id=$1', [id, status]);
  const both = async () => [await read(s.author, post.id), await read(s.reader, post.id)];
  const before = await both();
  expect(before[1].quotes).toHaveLength(2);
  await suspend(s.other.user.id, 'suspended');
  expect(await both()).toEqual(before);
  await suspend(s.other.user.id, 'active');
  await suspend(s.author.user.id, 'suspended');
  await noCode(get(s.reader, post.id), 404, 'POST_NOT_FOUND');
  await noCode(mark(s.reader, post.id), 404, 'POST_NOT_FOUND');
  await noCode(unmark(s.reader, post.id), 404, 'POST_NOT_FOUND');
  await noCode(api.post('/api/reports').set(s.reader.auth).send({ postId: post.id, reason: 'x' }), 404, 'POST_NOT_FOUND');
  expect(await listed(s.reader, [post.id])).toEqual([]);
});
