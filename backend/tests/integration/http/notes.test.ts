import { expect, test } from 'vitest';
import { api, db, iso, register, str, vacate } from '../../helpers/fixtures.ts';
import { createGroup, gurl, linkFor, type Account } from '../../helpers/groups.ts';
import { made, old, read } from '../../helpers/posts.ts';
import {
  chat, consent, group, member, mine, noCode, patch, pin, pinned, published, remove, room, say, shared,
} from '../../helpers/notes.ts';

const person = (who: Account) => ({ userId: who.user.id, username: who.user.username, displayName: 'Ada',
  avatarUrl: who.user.avatarUrl ? str : null });
const contributor = (who: Account) => ({ userId: who.user.id, displayName: 'Ada', avatarUrl: str });
const gone404 = (who: Account, messageId: string) => noCode(pin(who, messageId), 404, 'MESSAGE_NOT_FOUND');

test('every endpoint needs a token and refuses a bad body', async () => {
  const id = crypto.randomUUID();
  await api.get('/api/notes').expect(401);
  await api.get('/api/notes/public').expect(401);
  await api.get('/api/notes/about-me').expect(401);
  await api.post('/api/notes').send({ messageId: id }).expect(401);
  await api.patch('/api/notes/' + id).send({ public: true }).expect(401);
  await api.put('/api/notes/' + id + '/consent').send({ agree: true }).expect(401);
  await api.delete('/api/notes/' + id).expect(401);
  await api.get(gurl(id, '/notes')).expect(401);
  const me = await register();
  for (const body of [{}, { messageId: 'x' }, { messageId: id, share: 'public' }])
    await api.post('/api/notes').set(me.auth).send(body).expect(400);
  for (const body of [{}, { share: 'all' }, { public: 1 }, { share: 'private', public: true }])
    await patch(me, id, body).expect(400);
  await api.put('/api/notes/' + id + '/consent').set(me.auth).send({}).expect(400);
  await remove(me, 'x').expect(400);
});

test('pin from a public room: the note, its shape, and a second pin changes nothing', async () => {
  const host = await register(), me = await register();
  const { id } = await room(host);
  const messageId = await say(id, host, 'the insight');
  const { body } = await pin(me, messageId).expect(201);
  expect(body).toEqual({ ok: true, note: { id: str, body: 'the insight', saidAt: iso, createdAt: iso,
    contributor: contributor(host), pinnedBy: person(me), question: null, group: null, share: 'private',
    publicStatus: 'none', post: null } });
  expect((await pin(me, messageId).expect(200)).body).toEqual(body);
  expect((await mine(me))).toEqual([body.note]);
  expect(await mine(host)).toEqual([]);
  expect((await db.query('SELECT 1 FROM domain_events WHERE user_id=$1', [host.user.id])).rows.length)
    .toBe((await db.query(`SELECT 1 FROM domain_events WHERE user_id=$1 AND type<>'note.public_asked'`,
      [host.user.id])).rows.length);
  await noCode(pin(me, messageId, 'group'), 400, 'INVALID_INPUT');
});

test('who may pin from a private room, and every other message is the same 404', async () => {
  const host = await register(), active = await register(), left = await register(), banned = await register(),
    stranger = await register(), admin = await register();
  const { id } = await room(host, 'private');
  await member(id, active);
  await member(id, left, 'left');
  await member(id, banned, 'banned');
  const messageId = await say(id, host);
  for (const who of [host, active]) await pin(who, messageId).expect(201);
  for (const who of [left, banned, stranger]) await gone404(who, messageId);
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
  await api.post('/api/admin/rooms/' + id + '/entry').set(admin.auth).send({ reason: 'review' }).expect(201);
  await api.get('/api/rooms/' + id + '/messages').set(admin.auth).expect(200);
  await gone404(admin, messageId);
  // The pass is no way in, and it takes nothing away from an admin who is a member.
  await member(id, admin);
  await pin(admin, messageId).expect(201);

  await vacate(host); // one live seat per account (091)
  await vacate(host); // one live seat per account (091)
  const open = await room(host);
  await member(open.id, banned, 'banned');
  const good = await say(open.id, host);
  await gone404(banned, good);
  const deleted = await say(open.id, host), hidden = await say(open.id, host);
  await db.query('UPDATE room_messages SET deleted_at=clock_timestamp() WHERE id=$1', [deleted]);
  await db.query('UPDATE room_messages SET deleted_at=clock_timestamp(),hidden_at=clock_timestamp() WHERE id=$1', [hidden]);
  const file = await say(open.id, host, 'f', { type: 'file' });
  const question = (await db.query('INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous) VALUES($1,$2,$3,$4,false) RETURNING id',
    [open.id, open.sessionId, host.user.id, 'q'])).rows[0].id;
  for (const bad of [deleted, hidden, file, question, crypto.randomUUID()]) await gone404(stranger, bad);
  await db.query("UPDATE study_rooms SET status='archived' WHERE id=$1", [open.id]);
  await gone404(stranger, good);
});

test('a group room and a group chat: members only, and the share choice', async () => {
  const g = await group(), stranger = await register();
  const inRoom = await say(g.roomId, g.owner), inChat = await chat(g.id, g.owner);
  for (const messageId of [inRoom, inChat]) {
    await gone404(stranger, messageId);
    const note = (await pin(g.a, messageId, 'group').expect(201)).body.note;
    expect(note).toMatchObject({ share: 'group', group: { id: g.id, name: 'Graph club' }, publicStatus: 'none' });
    expect((await pin(g.a, messageId, 'private').expect(200)).body.note).toEqual(note);
  }
  expect((await shared(g.b, g.id))).toHaveLength(2);
  await noCode(api.get(gurl(g.id, '/notes')).set(stranger.auth), 404, 'GROUP_NOT_FOUND');
  // A private pin of a group member is not listed, and it says where it could be shared.
  const own = await pinned(g.b, inChat);
  expect((await mine(g.b))[0]).toMatchObject({ share: 'private', group: { id: g.id } });
  expect((await shared(g.a, g.id)).map((n: { id: string }) => n.id)).not.toContain(own);
  expect((await patch(g.b, own, { share: 'group' }).expect(200)).body.note.share).toBe('group');
  expect(await shared(g.a, g.id)).toHaveLength(3);
  await patch(g.b, own, { share: 'private' }).expect(200);
  expect(await shared(g.a, g.id)).toHaveLength(2);
  // Outside a group there is nothing to share with; neither for someone who reads a public room of no group.
  const open = await room(stranger);
  const outside = await pinned(g.a, await say(open.id, stranger));
  await noCode(patch(g.a, outside, { share: 'group' }), 400, 'INVALID_INPUT');
  await noCode(pin(g.a, await say(open.id, stranger), 'group'), 400, 'INVALID_INPUT');
});

test('only the pinner changes or deletes a note', async () => {
  const g = await group(), stranger = await register();
  const id = await pinned(g.a, await chat(g.id, g.owner), 'group');
  for (const who of [g.owner, g.b, stranger]) {
    await noCode(patch(who, id, { share: 'private' }), 404, 'NOTE_NOT_FOUND');
    await noCode(patch(who, id, { public: true }), 404, 'NOTE_NOT_FOUND');
    await noCode(remove(who, id), 404, 'NOTE_NOT_FOUND');
  }
  await noCode(remove(g.a, crypto.randomUUID()), 404, 'NOTE_NOT_FOUND');
  expect((await remove(g.a, id).expect(200)).body).toEqual({ ok: true });
  await noCode(remove(g.a, id), 404, 'NOTE_NOT_FOUND');
  expect(await mine(g.a)).toEqual([]);
});

test.each(['mine', 'group', 'public'])('%s: pages of 20 with equal times', async list => {
  const g = await group();
  const ids: string[] = [];
  for (let i = 0; i < 23; i++) ids.push((await db.query(
    `WITH m AS (INSERT INTO room_messages(group_id,sender_user_id,body) VALUES($1,$2,'x') RETURNING id)
     INSERT INTO notes(owner_user_id,message_id,is_shared,public_status,public_at,created_at)
     SELECT $2,id,true,'agreed','2999-01-01T00:00:00.123456Z','2025-01-01T00:00:00.123456Z' FROM m RETURNING id`,
    [g.id, g.a.user.id])).rows[0].id);
  const url = list === 'mine' ? '/api/notes' : list === 'group' ? gurl(g.id, '/notes') : '/api/notes/public';
  const page = async (query = '') => (await api.get(url + query).set(g.a.auth).expect(200)).body;
  const first = await page(), second = await page('?before=' + first.notes.at(-1).id);
  expect([first.notes.length, first.hasMore]).toEqual([20, true]);
  const seen = [...first.notes, ...second.notes].map(n => n.id);
  expect(seen.slice(0, 23)).toEqual([...ids].sort().reverse());
  if (list !== 'public') expect([second.notes.length, second.hasMore]).toEqual([3, false]);
  for (const bad of ['x', '', crypto.randomUUID()])
    await api.get(url + '?before=' + bad).set(g.a.auth).expect(400);
  await db.query('DELETE FROM notes WHERE id=ANY($1)', [ids]);
});

test('a deleted message takes the note from every list, for the pinner too', async () => {
  const g = await group();
  const messageId = await chat(g.id, g.owner);
  const id = await pinned(g.a, messageId, 'group');
  await patch(g.a, id, { public: true }).expect(200);
  await consent(g.owner, id, true).expect(200);
  expect(await published(g.b, [id])).toHaveLength(1);
  await api.delete(gurl(g.id, '/messages/' + messageId)).set(g.owner.auth).expect(200);
  expect([await mine(g.a), await shared(g.b, g.id), await published(g.b, [id])]).toEqual([[], [], []]);
  await noCode(patch(g.a, id, { share: 'private' }), 404, 'NOTE_NOT_FOUND');
  await noCode(remove(g.a, id), 404, 'NOTE_NOT_FOUND');
  await noCode(consent(g.owner, id, false), 404, 'NOTE_NOT_FOUND');
});

test('a deleted contributor stays as "Deleted user", not public and never again', async () => {
  const g = await group();
  const id = await pinned(g.a, await chat(g.id, g.b), 'group');
  await patch(g.a, id, { public: true }).expect(200);
  await consent(g.b, id, true).expect(200);
  await api.delete('/api/users/me').set(g.b.auth).send({ password: 'password' }).expect(200);
  const nobody = { userId: null, displayName: 'Deleted user', avatarUrl: null };
  for (const note of [(await mine(g.a))[0], (await shared(g.owner, g.id))[0]])
    expect(note).toMatchObject({ id, contributor: nobody, publicStatus: 'none' });
  expect(await published(g.a, [id])).toEqual([]);
  await noCode(patch(g.a, id, { public: true }), 409, 'INVALID_STATE');
  await patch(g.a, id, { public: false }).expect(200);
  await noCode(patch(g.a, id, { public: true }), 409, 'INVALID_STATE');
});

test("the pinner's account takes the note with it, also the public one", async () => {
  const g = await group();
  const id = await pinned(g.a, await chat(g.id, g.a), 'group');
  await patch(g.a, id, { public: true }).expect(200);
  expect(await published(g.b, [id])).toHaveLength(1);
  await api.delete('/api/users/me').set(g.a.auth).send({ password: 'password' }).expect(200);
  expect([await shared(g.b, g.id), await published(g.b, [id])]).toEqual([[], []]);
  expect((await db.query('SELECT 1 FROM notes WHERE id=$1', [id])).rows).toEqual([]);
});

test('a pinner who leaves takes it out of the group and keeps it', async () => {
  const g = await group();
  await pinned(g.a, await chat(g.id, g.owner), 'group');
  await pinned(g.a, await say(g.roomId, g.owner), 'group');
  await api.post(gurl(g.id, '/leave')).set(g.a.auth).expect(200);
  expect(await shared(g.b, g.id)).toEqual([]);
  const kept = await mine(g.a);
  expect(kept).toHaveLength(2);
  for (const note of kept) expect(note).toMatchObject({ group: null, share: 'private' });
});

test.each(['leave', 'remove'])('%s keeps group chat and room notes private after rejoining', async action => {
  const g = await group();
  const join = async (id: string) => {
    await api.post(gurl(id, '/join')).set(g.a.auth).send({ inviteCode: await linkFor(id, g.owner) }).expect(200);
  };
  const other = await createGroup(g.owner, 'Other group');
  await join(other.id);
  const message = await chat(g.id, g.owner);
  const chatNote = await pinned(g.a, message, 'group');
  const roomNote = await pinned(g.a, await say(g.roomId, g.a), 'group');
  const privateNote = await pinned(g.a, await chat(g.id, g.owner));
  const memberNote = await pinned(g.b, message, 'group');
  const otherNote = await pinned(g.a, await chat(other.id, g.owner), 'group');
  await patch(g.a, chatNote, { public: true }).expect(200);
  await consent(g.owner, chatNote, true).expect(200);
  await old(g.a);
  const post = await made(g.a, [roomNote]);
  const beforePost = await read(g.b, post.id);
  const beforePublic = await published(g.b, [chatNote]);
  expect(beforePublic).toHaveLength(1);
  const sharedIds = async (id: string, who = g.b) =>
    (await shared(who, id)).map((note: { id: string }) => note.id).sort();
  expect(await sharedIds(g.id)).toEqual([chatNote, memberNote, roomNote].sort());
  if (action === 'leave') await api.post(gurl(g.id, '/leave')).set(g.a.auth).expect(200);
  else await api.delete(gurl(g.id, '/members/' + g.a.user.id)).set(g.owner.auth).expect(200);
  expect(await sharedIds(g.id)).toEqual([memberNote]);
  await join(g.id);
  expect(await sharedIds(g.id)).toEqual([memberNote]);
  const notes = new Map((await mine(g.a)).map((note: { id: string }) => [note.id, note]));
  for (const id of [chatNote, roomNote, privateNote])
    expect(notes.get(id)).toMatchObject({ share: 'private', group: { id: g.id } });
  expect(notes.get(chatNote)).toMatchObject({ publicStatus: 'agreed' });
  expect(notes.get(roomNote)).toMatchObject({ post: { id: post.id } });
  expect(await sharedIds(other.id, g.owner)).toEqual([otherNote]);
  expect(await published(g.b, [chatNote])).toEqual(beforePublic);
  expect(await read(g.b, post.id)).toEqual(beforePost);
  for (const id of [chatNote, roomNote]) await patch(g.a, id, { share: 'group' }).expect(200);
  expect(await sharedIds(g.id)).toEqual([chatNote, memberNote, roomNote].sort());
});

test('a departure that fails at commit preserves membership and note sharing', async () => {
  const g = await group();
  const note = await pinned(g.a, await say(g.roomId, g.owner), 'group');
  await db.query(`CREATE FUNCTION refuse_059_departure() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'test departure rollback'; END; $$;
    CREATE CONSTRAINT TRIGGER refuse_059_departure AFTER DELETE ON group_members
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.group_id = '${g.id}')
      EXECUTE FUNCTION refuse_059_departure()`);
  try {
    await api.post(gurl(g.id, '/leave')).set(g.a.auth).expect(500);
    await api.get(gurl(g.id)).set(g.a.auth).expect(200);
    expect(await shared(g.b, g.id)).toMatchObject([{ id: note, share: 'group' }]);
  } finally {
    await db.query('DROP TRIGGER refuse_059_departure ON group_members; DROP FUNCTION refuse_059_departure()');
  }
});

test('a deleted group: its chat takes the note, a note from its room stays private', async () => {
  const g = await group();
  await pinned(g.a, await chat(g.id, g.owner), 'group');
  const inRoom = await pinned(g.a, await say(g.roomId, g.owner), 'group');
  for (const who of [g.a, g.b]) await api.post(gurl(g.id, '/leave')).set(who.auth).expect(200);
  await api.post(gurl(g.id, '/leave')).set(g.owner.auth).expect(200);
  expect((await db.query('SELECT 1 FROM study_groups WHERE id=$1', [g.id])).rows).toEqual([]);
  expect(await mine(g.a)).toMatchObject([{ id: inRoom, group: null, share: 'private' }]);
});

test('a closed room, a kick and a ban leave the note', async () => {
  const host = await register(), me = await register(), other = await register();
  const { id } = await room(host, 'private');
  await member(id, me);
  await member(id, other);
  const messageId = await say(id, host);
  for (const who of [me, other]) await pin(who, messageId).expect(201);
  for (const [who, action] of [[me, 'kick'], [other, 'ban']] as const)
    await api.patch('/api/rooms/' + id + '/members/' + who.user.id).set(host.auth).send({ action }).expect(200);
  await api.post('/api/rooms/' + id + '/close').set(host.auth).expect(200);
  for (const who of [me, other]) {
    expect(await mine(who)).toHaveLength(1);
    await noCode(pin(who, messageId), 404, 'MESSAGE_NOT_FOUND');
  }
});

test('the question of an answer is there only while it is not deleted', async () => {
  const host = await register(), me = await register();
  const { id, sessionId } = await room(host);
  const question = (await db.query('INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous) VALUES($1,$2,$3,$4,false) RETURNING id',
    [id, sessionId, host.user.id, 'why a heap?'])).rows[0].id;
  await pin(me, await say(id, host, 'because', { questionId: question })).expect(201);
  expect((await mine(me))[0].question).toEqual({ body: 'why a heap?' });
  await db.query('UPDATE questions SET deleted_at=clock_timestamp() WHERE id=$1', [question]);
  expect((await mine(me))[0].question).toBeNull();
});

test('the export holds my notes, with the text only of my own words', async () => {
  const me = await register(), other = await register();
  const { id } = await room(other);
  const own = await say(id, me, 'my own words'), foreign = await say(id, other, 'words of somebody else');
  for (const messageId of [own, foreign]) await pin(me, messageId).expect(201);
  await pin(other, own).expect(201);
  const { body } = await api.get('/api/users/me/export').set(me.auth).expect(200);
  const note = (text: string | null) => ({ createdAt: iso, share: 'private', publicStatus: 'none', publicAt: null, text });
  expect(body.discussion.notes).toEqual([note('my own words'), note(null)]);
  expect(JSON.stringify(body.discussion)).not.toContain('words of somebody else');
});
