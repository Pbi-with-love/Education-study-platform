import { beforeEach, expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';
import { noCode } from '../../helpers/notes.ts';
import { agree, made, mark, old, posts, read, setup, unmark } from '../../helpers/posts.ts';

// The list is one for everyone, so earlier posts are moved away.
beforeEach(() => db.query('DELETE FROM posts'));

async function readers(n: number) {
  const all = await Promise.all(Array.from({ length: n }, () => register()));
  await old(...all);
  return all;
}
const notable = async (who: Account): Promise<string[]> =>
  (await api.get(posts + '/notable').set(who.auth).expect(200)).body.posts.map((p: { id: string }) => p.id);
const report = (who: Account, postId: string) => api.post('/api/reports').set(who.auth).send({ postId, reason: 'x' });
const seed = async (authorId: string) => (await db.query<{ id: string }>(
  `INSERT INTO posts(author_user_id,title,body,published_at) VALUES($1,'t','b',clock_timestamp()) RETURNING id`,
  [authorId])).rows[0].id;
const markedBy = (postId: string, who: Account[]) => db.query(
  `INSERT INTO post_marks(post_id,user_id,is_counted,created_at) SELECT $1,unnest($2::uuid[]),true,clock_timestamp()`,
  [postId, who.map(w => w.user.id)]);

test('4 marks are not enough, 5 are; a young account does not count', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own]);
  expect(await notable(s.reader)).toEqual([]);
  const four = await readers(4);
  for (const who of four) expect((await mark(who, post.id).expect(200)).body).toMatchObject({ isMarked: true, isCounted: true });
  const young = await register();
  await db.query(`UPDATE users SET created_at=clock_timestamp()-interval '6 days' WHERE id=$1`, [young.user.id]);
  expect((await mark(young, post.id).expect(200)).body)
    .toEqual({ ok: true, isMarked: true, isCounted: false, helpfulCount: 4 });
  await old(young);
  expect((await mark(young, post.id).expect(200)).body.isCounted).toBe(false);
  expect(await notable(s.reader)).toEqual([]);
  const [fifth] = await readers(1);
  await mark(fifth, post.id).expect(200);
  expect(await notable(s.reader)).toEqual([post.id]);
  const card = (await api.get(posts + '/notable').set(s.reader.auth).expect(200)).body.posts[0];
  expect(card).toMatchObject({ id: post.id, excerpt: 'Body', helpfulCount: 5, isCovered: false });
});

test('mark, repeat, undo; nobody is named; the author and the quoted may not', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own, s.theirs]);
  await old(s.reader);
  for (const who of [s.author, s.other]) {
    expect((await read(who, post.id)).canMark).toBe(false);
    await noCode(mark(who, post.id), 403, 'INVALID_TARGET');
  }
  const first = { ok: true, isMarked: true, isCounted: true, helpfulCount: 1 };
  expect((await mark(s.reader, post.id).expect(200)).body).toEqual(first);
  expect((await mark(s.reader, post.id).expect(200)).body).toEqual(first);
  expect(await read(s.reader, post.id)).toMatchObject({ isMarked: true, canMark: true, helpfulCount: 1 });
  expect(JSON.stringify(await read(s.author, post.id))).not.toContain(s.reader.user.id);
  const none = { ok: true, isMarked: false, helpfulCount: 0 };
  expect((await unmark(s.reader, post.id).expect(200)).body).toEqual(none);
  expect((await unmark(s.reader, post.id).expect(200)).body).toEqual(none);
  // Someone quoted after marking keeps their mark.
  await mark(s.reader, post.id).expect(200);
  const theirs = await s.pinOf(s.reader);
  await api.patch(posts + '/' + post.id).set(s.author.auth).send({ noteIds: [s.own, theirs] }).expect(200);
  await agree(s.reader, theirs, 1).expect(200);
  expect((await read(s.reader, post.id)).helpfulCount).toBe(1);
  await noCode(mark(s.reader, crypto.randomUUID()), 404, 'POST_NOT_FOUND');
  await noCode(unmark(s.reader, crypto.randomUUID()), 404, 'POST_NOT_FOUND');
});

test('the 31st new mark of a day is refused', async () => {
  const author = await register(), [reader] = await readers(1);
  const ids = [];
  for (let i = 0; i < 31; i++) ids.push(await seed(author.user.id));
  for (const id of ids.slice(0, 30)) await mark(reader, id).expect(200);
  await noCode(mark(reader, ids[30]), 429, 'RATE_LIMITED');
  expect((await read(reader, ids[30])).helpfulCount).toBe(0);
  await mark(reader, ids[0]).expect(200);
});

test('7 days and a minute old, covered, hidden: out; one per author', async () => {
  const author = await register(), other = await register(), five = await readers(5);
  const first = await seed(author.user.id), second = await seed(author.user.id), third = await seed(other.user.id);
  for (const id of [first, second, third]) await markedBy(id, five);
  await markedBy(first, await readers(1));
  expect(await notable(author)).toEqual([first, third]);
  const set = (column: string, value: string) => db.query(`UPDATE posts SET ${column}=${value} WHERE id=$1`, [first]);
  await set('published_at', `clock_timestamp()-interval '7 days 1 minute'`);
  expect(await notable(author)).toEqual([third, second]);
  await set('published_at', `clock_timestamp()-interval '6 days 23 hours'`);
  expect(await notable(author)).toEqual([first, third]);
  await set('hidden_at', 'clock_timestamp()');
  expect(await notable(author)).toEqual([third, second]);
  await set('hidden_at', 'NULL');
  const young = [await register(), await register(), await register()];
  for (const who of young) await report(who, first).expect(201);
  expect(await notable(author)).toEqual([first, third]);
  const [a, b, c] = await readers(3);
  await report(a, first).expect(201);
  await report(b, first).expect(201);
  expect(await notable(author)).toEqual([first, third]);
  await report(c, first).expect(201);
  expect(await notable(author)).toEqual([third, second]);
  expect(await read(author, first)).toMatchObject({ isCovered: true });
});

test('a report keeps the title and text of the author, once', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own, s.theirs]);
  await agree(s.other, s.theirs, 1).expect(200);
  await noCode(report(s.author, post.id), 403, 'INVALID_TARGET');
  await noCode(report(s.reader, crypto.randomUUID()), 404, 'POST_NOT_FOUND');
  await noCode(api.post('/api/reports').set(s.reader.auth).send({ postId: post.id, noteId: s.own, reason: 'x' }), 400, 'INVALID_INPUT');
  await report(s.reader, post.id).expect(201);
  await report(s.reader, post.id).expect(200);
  const { rows } = await db.query('SELECT * FROM reports WHERE target_id=$1', [post.id]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ target_type: 'post', content: 'Title\n\nBody', reported_user_id: s.author.user.id,
    room_id: null, group_id: null, is_counted: false });
  expect(rows[0].content).not.toContain(s.theirWords);
  // A shown quote is reported on its own, as before.
  await api.post('/api/reports').set(s.reader.auth).send({ noteId: s.theirs, reason: 'x' }).expect(201);
});
