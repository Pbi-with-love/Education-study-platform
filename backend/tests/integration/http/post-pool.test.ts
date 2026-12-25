import { expect, test } from 'vitest';
import { api } from '../../helpers/fixtures.ts';
import { group, patch, pinned, say } from '../../helpers/notes.ts';
import { edit, get, list, made, setup } from '../../helpers/posts.ts';

// More than the pool holds: a second connection inside a transaction would never be free.
async function all(status: number, request: () => PromiseLike<{ status: number }>) {
  const answers = await Promise.all(Array.from({ length: 30 }, () => request()));
  expect(answers.map(answer => answer.status)).toEqual(Array(30).fill(status));
}

test('30 reads by the author at once all answer, and others still work', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own, s.theirs]);
  await all(200, () => get(s.author, post.id).timeout(10_000));
  await list(s.reader);
});

test('30 refused changes by someone else at once all answer', async () => {
  const s = await setup();
  const post = await made(s.author, [s.own]);
  await all(403, () => edit(s.reader, post.id, { title: 'x' }).timeout(10_000));
  await list(s.reader);
});

test('30 shares of a note with the group at once all answer', async () => {
  const g = await group();
  const note = await pinned(g.a, await say(g.roomId, g.b));
  await all(200, () => patch(g.a, note, { share: 'group' }).timeout(10_000));
  await api.get('/api/notes').set(g.b.auth).expect(200);
});
