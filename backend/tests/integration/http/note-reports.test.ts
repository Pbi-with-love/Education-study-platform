import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { gurl, type Account } from '../../helpers/groups.ts';
import { chat, consent, group, mine, noCode, patch, pinned, published, room, say } from '../../helpers/notes.ts';

const report = (who: Account, noteId: string, extra: object = {}) =>
  api.post('/api/reports').set(who.auth).send({ noteId, reason: 'why', ...extra });
async function admin() {
  const who = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [who.user.id]);
  return who;
}
const hide = (who: Account, reportId: string, hidden: boolean) =>
  api.put('/api/admin/reports/' + reportId + '/content').set(who.auth).send({ hidden, reason: 'x' }).expect(200);
const stored = async (noteId: string) => (await db.query(
  `SELECT r.* FROM reports r JOIN notes n ON n.message_id=r.target_id WHERE n.id=$1`, [noteId])).rows;

test('a stranger reports a public note from a private room', async () => {
  const host = await register(), pinner = await register(), stranger = await register(), mod = await admin();
  const { id: roomId } = await room(host, 'private');
  const messageId = await say(roomId, host, 'rude words');
  await db.query("INSERT INTO room_members(room_id,user_id,member_status) VALUES($1,$2,'active')", [roomId, pinner.user.id]);
  const note = await pinned(pinner, messageId);
  await noCode(report(stranger, note), 404, 'NOTE_NOT_FOUND');
  await patch(pinner, note, { public: true }).expect(200);
  await noCode(report(stranger, note), 404, 'NOTE_NOT_FOUND');
  await consent(host, note, true).expect(200);
  for (const extra of [{ roomId }, { groupId: roomId }, { targetType: 'message' }, { targetId: messageId }])
    await report(stranger, note, extra).expect(400);
  await noCode(report(host, note), 403, 'INVALID_TARGET');
  expect((await report(stranger, note).expect(201)).body).toEqual({ ok: true });
  expect((await report(stranger, note).expect(200)).body).toEqual({ ok: true });
  expect(await stored(note)).toMatchObject([{ room_id: roomId, group_id: null, target_type: 'message',
    target_id: messageId, reported_user_id: host.user.id, content: 'rude words' }]);
  const seen = (await api.get('/api/rooms/' + roomId + '/reports').set(host.auth).expect(200)).body.reports;
  expect(seen).toEqual([]);
  await api.get('/api/rooms/' + roomId + '/reports').set(stranger.auth).expect(403);
  const listed = (await api.get('/api/admin/reports').set(mod.auth).expect(200)).body.reports
    .find((r: { targetId: string }) => r.targetId === messageId);
  expect(listed).toMatchObject({ content: 'rude words', contentState: 'visible' });
  await hide(mod, listed.id, true);
  expect([await mine(pinner), await published(stranger, [note])]).toEqual([[], []]);
  await noCode(report(await register(), note), 404, 'NOTE_NOT_FOUND');
  await hide(mod, listed.id, false);
  expect(await published(stranger, [note])).toHaveLength(1);
});

test('the staff of the room see the text and delete it, and the note is gone', async () => {
  const host = await register(), author = await register(), pinner = await register(), stranger = await register();
  const { id: roomId } = await room(host);
  const messageId = await say(roomId, author, 'bad advice');
  const note = await pinned(pinner, messageId);
  await patch(pinner, note, { public: true }).expect(200);
  await consent(author, note, true).expect(200);
  await report(stranger, note).expect(201);
  expect((await api.get('/api/rooms/' + roomId + '/reports').set(host.auth).expect(200)).body.reports)
    .toMatchObject([{ targetType: 'message', targetId: messageId, content: 'bad advice' }]);
  await db.query('UPDATE room_messages SET deleted_at=clock_timestamp() WHERE id=$1', [messageId]);
  expect([await mine(pinner), await published(stranger, [note])]).toEqual([[], []]);
  await noCode(report(await register(), note), 404, 'NOTE_NOT_FOUND');
});

test('a note from a group chat is a report about the group', async () => {
  const g = await group(), stranger = await register();
  const messageId = await chat(g.id, g.owner, 'chat words');
  const note = await pinned(g.a, messageId);
  await patch(g.a, note, { public: true }).expect(200);
  await consent(g.owner, note, true).expect(200);
  await report(stranger, note).expect(201);
  expect(await stored(note)).toMatchObject([{ room_id: null, group_id: g.id, content: 'chat words' }]);
  expect((await api.get(gurl(g.id, '/reports')).set(g.owner.auth).expect(200)).body.reports).toEqual([]);
  await api.delete(gurl(g.id, '/messages/' + messageId)).set(g.owner.auth).expect(200);
  expect(await mine(g.a)).toEqual([]);
});

test('ten reports per caller', async () => {
  const me = await register(), stranger = await register();
  const { id } = await room(me);
  const note = await pinned(me, await say(id, me));
  await patch(me, note, { public: true }).expect(200);
  for (let i = 0; i < 10; i++) await report(stranger, note).expect(i ? 200 : 201);
  await noCode(report(stranger, note), 429, 'RATE_LIMITED');
});
