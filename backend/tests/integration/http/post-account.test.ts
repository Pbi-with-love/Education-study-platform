import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';
import { agree, made, mark, old, read, setup, statusOf } from '../../helpers/posts.ts';

const remove = (who: Account) => api.delete('/api/users/me').set(who.auth).send({ password: 'password' }).expect(200);
async function nowhere(who: Account) {
  const tables = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public'");
  for (const { name } of tables.rows)
    expect((await db.query('SELECT 1 FROM ' + name + ' t WHERE to_jsonb(t)::text LIKE ANY($1)',
      [[who.user.id, who.credentials.username].map(x => '%' + x + '%')])).rowCount, name).toBe(0);
}
async function seed() {
  const s = await setup();
  const post = await made(s.author, [s.own, s.theirs], { title: 'the post title', body: 'the post text' });
  await agree(s.other, s.theirs, 1).expect(200);
  await old(s.reader);
  await mark(s.reader, post.id).expect(200);
  return { ...s, post };
}
const data = async (who: Account) => (await api.get('/api/users/me/export').set(who.auth).expect(200)).body.discussion;

test('export: my posts and the dates of my marks, nothing by others', async () => {
  const s = await seed();
  expect(await data(s.author)).toMatchObject({ posts: [{ title: 'the post title', body: 'the post text',
    publishedAt: expect.any(String), editedAt: null }], postMarks: [] });
  expect((await data(s.reader)).postMarks).toEqual([{ createdAt: expect.any(String) }]);
  for (const who of [s.reader, s.other]) {
    const mine = JSON.stringify(await data(who));
    expect(mine).not.toContain('the post title');
    expect(mine).not.toContain(s.post.id);
    expect((await data(who)).posts).toEqual([]);
  }
});

test('the author is deleted: posts, notes and marks are gone', async () => {
  const s = await seed();
  await remove(s.author);
  await nowhere(s.author);
  expect((await db.query('SELECT 1 FROM posts WHERE id=$1', [s.post.id])).rowCount).toBe(0);
  expect((await db.query('SELECT 1 FROM post_marks WHERE post_id=$1', [s.post.id])).rowCount).toBe(0);
  expect((await db.query('SELECT 1 FROM notes WHERE id=ANY($1)', [[s.own, s.theirs]])).rowCount).toBe(0);
});

test('a contributor is deleted: their quotes are gone from every post at once', async () => {
  const s = await seed();
  await remove(s.other);
  await nowhere(s.other);
  const reader = await register();
  expect((await read(reader, s.post.id)).quotes.map((q: { id: string }) => q.id)).toEqual([s.own]);
  expect((await statusOf(s.own)).p).toBe(s.post.id);
});

test('a reader is deleted: their marks are gone', async () => {
  const s = await seed();
  await remove(s.reader);
  await nowhere(s.reader);
  expect((await read(s.author, s.post.id)).helpfulCount).toBe(0);
});
