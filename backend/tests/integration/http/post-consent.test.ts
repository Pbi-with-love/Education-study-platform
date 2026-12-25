import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { list as notifications, rows } from '../../helpers/notifications.ts';
import { aboutMe, consent, noCode, patch, published, remove } from '../../helpers/notes.ts';
import { agree, edit, erase, made, read, setup, statusOf, waiting } from '../../helpers/posts.ts';

const quotes = async (who: Parameters<typeof read>[0], id: string): Promise<string[]> =>
  (await read(who, id)).quotes.map((q: { id: string }) => q.id);
const events = async (userId: string) => (await db.query(
  `SELECT payload FROM domain_events WHERE type='note.public_asked' AND user_id=$1 ORDER BY created_at,id`,
  [userId])).rows.map(r => r.payload);

test('own quotes are agreed, others are asked, also after an earlier yes for the note alone', async () => {
  const s = await setup();
  const earlier = await s.pinOf(s.other);
  await patch(s.author, earlier, { public: true }).expect(200);
  await consent(s.other, earlier, true).expect(200);
  expect(await published(s.reader, [earlier])).toHaveLength(1);
  const open = await s.pinOf(s.other);
  await patch(s.author, open, { public: true }).expect(200);
  const post = await made(s.author, [s.own, s.theirs, earlier, open]);
  for (const [id, expected] of [[s.own, 'agreed'], [s.theirs, 'asked'], [earlier, 'asked'], [open, 'asked']])
    expect((await statusOf(id)).s).toBe(expected);
  expect(await quotes(s.reader, post.id)).toEqual([s.own]);
  for (const id of [s.theirs, earlier, open]) expect(await events(s.other.user.id))
    .toContainEqual({ noteId: id, postId: post.id, version: 1 });
  expect(await aboutMe(s.other)).toContainEqual(expect.objectContaining(
    { id: s.theirs, publicStatus: 'asked', post: { id: post.id, title: 'Title', version: 1 } }));
  // A quote is never in the public list, agreed or own.
  await agree(s.other, earlier, 1).expect(200);
  expect(await published(s.reader, [s.own, s.theirs, earlier, open])).toEqual([]);
});

test('agree, take back, edit, and agree with the old and the new version', async () => {
  const s = await setup();
  const post = await made(s.author, [s.theirs]);
  await noCode(agree(s.other, s.theirs), 409, 'POST_CHANGED');
  await noCode(agree(s.other, s.theirs, 2), 409, 'POST_CHANGED');
  expect((await statusOf(s.theirs)).s).toBe('asked');
  await noCode(agree(s.reader, s.theirs, 1), 404, 'NOTE_NOT_FOUND');
  expect((await agree(s.other, s.theirs, 1).expect(200)).body).toEqual({ ok: true, publicStatus: 'agreed' });
  expect(await quotes(s.reader, post.id)).toEqual([s.theirs]);
  await consent(s.other, s.theirs, false).expect(200);
  expect(await quotes(s.reader, post.id)).toEqual([]);
  await agree(s.other, s.theirs, 1).expect(200);
  await edit(s.author, post.id, { body: 'changed' }).expect(200);
  expect((await statusOf(s.theirs)).s).toBe('asked');
  expect(await quotes(s.reader, post.id)).toEqual([]);
  await noCode(agree(s.other, s.theirs, 1), 409, 'POST_CHANGED');
  expect((await statusOf(s.theirs)).s).toBe('asked');
  await agree(s.other, s.theirs, 2).expect(200);
  expect(await quotes(s.reader, post.id)).toEqual([s.theirs]);
});

test('a note without a post behaves as before, whatever postVersion says', async () => {
  const s = await setup();
  await patch(s.author, s.theirs, { public: true }).expect(200);
  await agree(s.other, s.theirs, 7).expect(200);
  expect(await published(s.reader, [s.theirs])).toHaveLength(1);
});

test('the pinner takes a quote out of sight and asks again for the current version', async () => {
  const s = await setup();
  const post = await made(s.author, [s.theirs]);
  await agree(s.other, s.theirs, 1).expect(200);
  await patch(s.author, s.theirs, { public: false }).expect(200);
  expect(await statusOf(s.theirs)).toEqual({ s: 'none', p: post.id });
  expect(await quotes(s.reader, post.id)).toEqual([]);
  await edit(s.author, post.id, { title: 'v2' }).expect(200);
  // Not asked for by an edit: the pinner had taken it back.
  expect((await statusOf(s.theirs)).s).toBe('none');
  expect((await patch(s.author, s.theirs, { public: true }).expect(200)).body.note.publicStatus).toBe('asked');
  expect((await events(s.other.user.id)).at(-1)).toEqual({ noteId: s.theirs, postId: post.id, version: 2 });
});

test('asked once per note, post and version; an edit while open asks no second time', async () => {
  const s = await setup();
  const post = await made(s.author, [s.theirs]);
  await drain();
  expect((await notifications(s.other)).notifications).toMatchObject([{ type: 'note_public_asked', noteId: s.theirs }]);
  await edit(s.author, post.id, { title: 'v2' }).expect(200);
  await drain();
  expect(await rows(s.other)).toHaveLength(1);
  expect(await events(s.other.user.id)).toHaveLength(1);
  await agree(s.other, s.theirs, 2).expect(200);
  await edit(s.author, post.id, { title: 'v3' }).expect(200);
  await patch(s.author, s.theirs, { public: false }).expect(200);
  await patch(s.author, s.theirs, { public: true }).expect(200);
  await drain();
  expect((await rows(s.other)).map(r => r.source_key))
    .toEqual([`note:${s.theirs}:${post.id}:1`, `note:${s.theirs}:${post.id}:3`]);
});

const gone = {
  'note removed from the post': async (s: Awaited<ReturnType<typeof setup>>, id: string) =>
    edit(s.author, id, { noteIds: [s.own] }).expect(200),
  'note deleted': async (s: Awaited<ReturnType<typeof setup>>) => remove(s.author, s.theirs).expect(200),
  'message deleted': async (s: Awaited<ReturnType<typeof setup>>) => db.query(
    'UPDATE room_messages SET deleted_at=clock_timestamp() WHERE id=(SELECT message_id FROM notes WHERE id=$1)', [s.theirs]),
  'contributor deleted': async (s: Awaited<ReturnType<typeof setup>>) =>
    api.delete('/api/users/me').set(s.other.auth).send({ password: 'password' }).expect(200),
};
test.each(Object.keys(gone) as (keyof typeof gone)[])('%s: the words are in no post, list or feed', async how => {
  const s = await setup();
  await api.put('/api/social/sharing').set(s.author.auth).send({ notes: true }).expect(200);
  await api.put('/api/social/following/' + s.author.user.id).set(s.reader.auth).expect(200);
  const post = await made(s.author, [s.own, s.theirs]);
  await agree(s.other, s.theirs, 1).expect(200);
  const everywhere = async () => {
    const paths = ['/api/posts/' + post.id, '/api/posts', '/api/notes/public', '/api/social/feed'];
    return (await Promise.all(paths.map(async p => (await api.get(p).set(s.reader.auth).expect(200)).text))).join();
  };
  expect(await everywhere()).toContain(s.theirWords);
  await gone[how](s, post.id);
  expect(await everywhere()).not.toContain(s.theirWords);
});

/** Holds the post, lets `first` and then `second` wait for it, and lets go. */
async function race(postId: string, first: () => PromiseLike<{ status: number; body: { code?: string } }>,
  second: () => PromiseLike<{ status: number; body: { code?: string } }>) {
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM posts WHERE id=$1 FOR UPDATE', [postId]);
    const a = first().then(r => r);
    await waiting(1);
    const b = second().then(r => r);
    await waiting(2);
    await lock.query('COMMIT');
    return [await a, await b].map(r => [r.status, r.body.code]);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
}
async function quoted() {
  const s = await setup();
  const post = await made(s.author, [s.theirs]);
  return { ...s, id: post.id as string, yes: () => agree(s.other, s.theirs, 1),
    change: () => edit(s.author, post.id, { title: 'changed' }), drop: () => erase(s.author, post.id) };
}
const ok = [200, undefined];
test('an edit before an agreement', async () => {
  const s = await quoted();
  expect(await race(s.id, s.change, s.yes)).toEqual([ok, [409, 'POST_CHANGED']]);
  expect((await statusOf(s.theirs)).s).toBe('asked');
});
test('an agreement before an edit', async () => {
  const s = await quoted();
  expect(await race(s.id, s.yes, s.change)).toEqual([ok, ok]);
  expect((await statusOf(s.theirs)).s).toBe('asked');
  expect(await quotes(s.reader, s.id)).toEqual([]);
});
test('a deletion before an agreement', async () => {
  const s = await quoted();
  expect(await race(s.id, s.drop, s.yes)).toEqual([ok, [409, 'POST_CHANGED']]);
  expect(await statusOf(s.theirs)).toEqual({ s: 'none', p: null });
  expect(await published(s.reader, [s.theirs])).toEqual([]);
});
test('an agreement before a deletion', async () => {
  const s = await quoted();
  expect(await race(s.id, s.yes, s.drop)).toEqual([ok, ok]);
  expect(await statusOf(s.theirs)).toEqual({ s: 'none', p: null });
  expect(await published(s.reader, [s.theirs])).toEqual([]);
});

test('two posts with the same note at once: one gets it', async () => {
  const s = await setup();
  const send = () => api.post('/api/posts').set(s.author.auth).send({ title: 't', body: 'b', noteIds: [s.theirs] });
  const both = await Promise.all([send(), send()]);
  expect(both.map(r => r.status).sort()).toEqual([201, 409]);
  const stranger = await register();
  expect(await quotes(stranger, both.find(r => r.status === 201)!.body.post.id)).toEqual([]);
});
