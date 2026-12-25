import { expect } from 'vitest';
import { api, createRoom, db, register } from './fixtures.ts';
import { addMember, createGroup, gurl, type Account } from './groups.ts';

export async function room(host: Account, visibility: 'public' | 'private' = 'public') {
  const made = await createRoom(host, undefined, { visibility });
  return { id: made.id as string, sessionId: made.activeSessionId as string };
}
export async function say(roomId: string, who: Account, body = 'aha ' + crypto.randomUUID(),
  extra: { questionId?: string; type?: string } = {}): Promise<string> {
  return (await db.query(
    `INSERT INTO room_messages(room_id,sender_user_id,body,message_type,question_id) VALUES($1,$2,$3,$4,$5) RETURNING id`,
    [roomId, who.user.id, body, extra.type ?? 'text', extra.questionId ?? null])).rows[0].id;
}
export const member = (roomId: string, who: Account, status = 'active') => db.query(
  `INSERT INTO room_members(room_id,user_id,member_status) VALUES($1,$2,$3)
   ON CONFLICT (room_id,user_id) DO UPDATE SET member_status=$3`, [roomId, who.user.id, status]);

export async function chat(groupId: string, who: Account, body = 'tip ' + crypto.randomUUID()): Promise<string> {
  return (await api.post(gurl(groupId, '/messages')).set(who.auth)
    .send({ body, clientMessageId: crypto.randomUUID() }).expect(201)).body.message.id;
}
/** A group with its owner, two members and its room. */
export async function group() {
  const owner = await register();
  const { id } = await createGroup(owner);
  const a = await addMember(id, owner), b = await addMember(id, owner);
  const roomId: string = (await api.post(gurl(id, '/room')).set(owner.auth).expect(201)).body.room.id;
  return { id: id as string, roomId, owner, a, b };
}

export const pin = (who: Account, messageId: string, share?: string) =>
  api.post('/api/notes').set(who.auth).send({ messageId, share });
export async function pinned(who: Account, messageId: string, share?: string): Promise<string> {
  return (await pin(who, messageId, share).expect(201)).body.note.id;
}
export const patch = (who: Account, noteId: string, body: object) =>
  api.patch('/api/notes/' + noteId).set(who.auth).send(body);
export const consent = (who: Account, noteId: string, agree: boolean) =>
  api.put('/api/notes/' + noteId + '/consent').set(who.auth).send({ agree });
export const remove = (who: Account, noteId: string) => api.delete('/api/notes/' + noteId).set(who.auth);

const get = async (who: Account, path: string) => (await api.get(path).set(who.auth).expect(200)).body;
export const mine = async (who: Account) => (await get(who, '/api/notes')).notes;
export const shared = async (who: Account, groupId: string) => (await get(who, gurl(groupId, '/notes'))).notes;
export const aboutMe = async (who: Account) => (await get(who, '/api/notes/about-me')).notes;
/** Other files publish too, so only the wanted notes are picked out of every page. */
export async function published(who: Account, ids: string[]) {
  const found: Record<string, unknown>[] = [];
  let before = '';
  for (let more = true; more;) {
    const page = await get(who, '/api/notes/public' + before);
    found.push(...page.notes.filter((n: { id: string }) => ids.includes(n.id)));
    more = page.hasMore;
    before = '?before=' + page.notes.at(-1)?.id;
  }
  return found;
}
export async function noCode(request: PromiseLike<{ status: number; body: { code?: string } }>, status: number,
  code: string) {
  const res = await request;
  expect([res.status, res.body.code]).toEqual([status, code]);
}
