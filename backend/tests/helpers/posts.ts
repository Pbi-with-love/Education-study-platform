import pg from 'pg';
import { vi, expect } from 'vitest';
import { api, db, register } from './fixtures.ts';
import type { Account } from './groups.ts';
import { pinned, room, say } from './notes.ts';

export const posts = '/api/posts';
export const create = (who: Account, body: object) => api.post(posts).set(who.auth).send(body);
export async function made(who: Account, noteIds: string[], extra: object = {}) {
  return (await create(who, { title: 'Title', body: 'Body', noteIds, ...extra }).expect(201)).body.post;
}
export const get = (who: Account, id: string) => api.get(posts + '/' + id).set(who.auth);
export const read = async (who: Account, id: string) => (await get(who, id).expect(200)).body.post;
export const edit = (who: Account, id: string, body: object) => api.patch(posts + '/' + id).set(who.auth).send(body);
export const erase = (who: Account, id: string) => api.delete(posts + '/' + id).set(who.auth);
export const mark = (who: Account, id: string) => api.put(posts + '/' + id + '/helpful').set(who.auth);
export const unmark = (who: Account, id: string) => api.delete(posts + '/' + id + '/helpful').set(who.auth);
export const agree = (who: Account, noteId: string, postVersion?: number) =>
  api.put('/api/notes/' + noteId + '/consent').set(who.auth).send({ agree: true, postVersion });
export const old = (...who: Account[]) => db.query(
  `UPDATE users SET created_at=clock_timestamp()-interval '8 days' WHERE id=ANY($1)`, [who.map(w => w.user.id)]);
export const list = async (who: Account, query = '') =>
  (await api.get(posts + query).set(who.auth).expect(200)).body as { posts: { id: string }[]; nextCursor: string | null };
/** All pages of the posts, to look for the wanted ones. */
export async function listed(who: Account, ids: string[], mine = false) {
  const found: string[] = [];
  let before: string | null = null;
  do {
    const query = new URLSearchParams({ ...(mine ? { mine: 'true' } : {}), ...(before ? { before } : {}) });
    const page = await list(who, '?' + query);
    found.push(...page.posts.map(p => p.id).filter(id => ids.includes(id)));
    before = page.nextCursor;
  } while (before);
  return found;
}

/** A public room with one note of the author's own words and one of another person's. */
export async function setup() {
  const [author, other, reader] = [await register(), await register(), await register()];
  const { id: roomId } = await room(author);
  const pinOf = async (who: Account, words = 'words ' + crypto.randomUUID(), by = author) =>
    pinned(by, await say(roomId, who, words));
  const own = await pinOf(author, 'my own words ' + crypto.randomUUID());
  const theirWords = 'their words ' + crypto.randomUUID();
  const theirs = await pinOf(other, theirWords);
  return { author, other, reader, roomId, own, theirs, theirWords, pinOf };
}
export const statusOf = async (noteId: string) =>
  (await db.query('SELECT public_status AS s,post_id AS p FROM notes WHERE id=$1', [noteId])).rows[0];
export async function queries(work: () => Promise<unknown>) {
  const spy = vi.spyOn(pg.Client.prototype, 'query');
  try {
    await work();
    return spy.mock.calls.length;
  } finally {
    spy.mockRestore();
  }
}
/** Waits until that many statements wait for a lock. */
export async function waiting(count: number) {
  await expect.poll(async () => (await db.query(`SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname=current_database() AND wait_event_type='Lock'`)).rows[0].n, { timeout: 10_000 }).toBe(count);
}
