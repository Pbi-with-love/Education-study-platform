import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, db, iso, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, invite, type Account } from '../../helpers/groups.ts';
import { discussion, list, rows, settle, tab } from '../../helpers/notifications.ts';
import { drain } from '../../helpers/events.ts';

const url = '/api/notifications';
const defaults = { mention: true, question_answered: true, answer_accepted: true,
  group_session_started: true, group_invited: true, note_public_asked: true, board_question_answered: true };
const insert = async (who: Account, n: number, extra: { actor?: string; roomId?: string; groupId?: string } = {},
  type = 'mention') => (await db.query(
  `INSERT INTO notifications(user_id,type,actor_user_id,room_id,group_id,source_key,created_at)
   SELECT $1,$2,$3,$4,$5,'test:'||gen_random_uuid(),'2025-01-01T00:00:00.123456Z' FROM generate_series(1,$6::int)
   RETURNING id`, [who.user.id, type, extra.actor ?? null, extra.roomId ?? null, extra.groupId ?? null, n]))
  .rows.map(r => r.id as string);

test('every endpoint needs a token', async () => {
  await api.get(url).expect(401);
  await api.post(url + '/read').send({ all: true }).expect(401);
  await api.get(url + '/settings').expect(401);
  await api.put(url + '/settings').send({}).expect(401);
});

test('pages of 20 over 45 with equal times, only my own, and a foreign before', async () => {
  const me = await register(), other = await register();
  const mine = await insert(me, 45);
  const [theirs] = await insert(other, 1);
  const seen: string[] = [];
  let before = '';
  for (const [size, more] of [[20, true], [20, true], [5, false]] as const) {
    const page = await list(me, before);
    expect([page.notifications.length, page.hasMore, page.unread]).toEqual([size, more, 45]);
    seen.push(...page.notifications.map(n => n.id));
    before = '?before=' + seen.at(-1);
  }
  expect(new Set(seen)).toEqual(new Set(mine));
  expect(seen).toEqual([...mine].sort().reverse());
  for (const bad of [theirs, crypto.randomUUID(), 'x', ''])
    expect((await api.get(url + '?before=' + bad).set(me.auth).expect(400)).body.code).toBe('INVALID_INPUT');
});

test('read by id and all; foreign ids ignored; the other tabs are told only about a change', async () => {
  const me = await register(), other = await register();
  const mine = await insert(me, 3);
  const [theirs] = await insert(other, 1);
  const one = await tab(me), two = await tab(me), foreign = await tab(other);
  const read = async (body: object) => (await api.post(url + '/read').set(me.auth).send(body).expect(200)).body;
  for (let i = 0; i < 2; i++)
    expect(await read({ ids: [mine[0], theirs, crypto.randomUUID()] })).toEqual({ ok: true, unread: 2 });
  await settle(one, two, foreign);
  for (const t of [one, two]) expect(t.read).toEqual([{ unread: 2 }]);
  expect(foreign.read).toEqual([]);
  expect((await list(other)).unread).toBe(1);
  expect((await list(me)).notifications.filter(n => n.isRead).map(n => n.id)).toEqual([mine[0]]);
  const at = (await rows(me)).find(r => r.id === mine[0]).read_at;
  for (let i = 0; i < 2; i++) expect(await read({ all: true })).toEqual({ ok: true, unread: 0 });
  await settle(one, two);
  expect(one.read).toEqual([{ unread: 2 }, { unread: 0 }]);
  expect((await rows(me)).find(r => r.id === mine[0]).read_at).toEqual(at);
  for (const bad of [{}, { ids: [] }, { ids: Array.from({ length: 101 }, () => crypto.randomUUID()) },
    { ids: ['x'] }, { all: false }, { all: true, ids: mine }])
    await api.post(url + '/read').set(me.auth).send(bad).expect(400);
});

test('settings: all on, any part, unknown refused, no row, kept beside other keys', async () => {
  const me = await register();
  await db.query('DELETE FROM user_settings WHERE user_id=$1', [me.user.id]);
  const get = async () => (await api.get(url + '/settings').set(me.auth).expect(200)).body;
  expect(await get()).toEqual({ ok: true, settings: defaults });
  const put = (body: object) => api.put(url + '/settings').set(me.auth).send(body);
  expect((await put({ mention: false }).expect(200)).body).toEqual({ ok: true, settings: { ...defaults, mention: false } });
  await db.query(`UPDATE user_settings SET notification_preferences=notification_preferences||'{"old":1}' WHERE user_id=$1`,
    [me.user.id]);
  await put({ group_invited: false }).expect(200);
  await put({}).expect(200);
  expect(await get()).toEqual({ ok: true, settings: { ...defaults, mention: false, group_invited: false } });
  for (const bad of [{ email: true }, { mention: 'no' }, { mention: true, extra: false }])
    expect((await put(bad).expect(400)).body.code).toBe('INVALID_INPUT');
  expect((await get()).settings.mention).toBe(false);
  expect((await db.query('SELECT notification_preferences AS p FROM user_settings WHERE user_id=$1', [me.user.id]))
    .rows[0].p).toEqual({ old: 1, mention: false, group_invited: false });
});

test('places vanish after a kick, a ban or leaving; a later name stays hidden; a closed room is named', async () => {
  const owner = await register(), kicked = await register(), banned = await register(), left = await register(),
    invited = await register();
  const { id: groupId } = await createGroup(owner);
  const groupBanned = await addMember(groupId, owner), leaver = await addMember(groupId, owner);
  const roomId: string = (await api.post(gurl(groupId, '/room')).set(owner.auth).expect(201)).body.room.id;
  const plain = (await api.post('/api/rooms').set(owner.auth).send({ title: 'Secret', visibility: 'private' })
    .expect(201)).body.room.id;
  for (const who of [kicked, banned, left])
    await db.query('INSERT INTO room_members(room_id,user_id) VALUES($1,$2)', [plain, who.user.id]);
  for (const who of [kicked, banned, left]) await insert(who, 1, { roomId: plain });
  await invite(groupId, owner, invited.credentials.username).expect(201);
  await drain();
  await db.query('DELETE FROM notifications WHERE user_id=$1', [invited.user.id]);
  await insert(invited, 1, { groupId }, 'group_invited');
  for (const who of [groupBanned, leaver]) await insert(who, 1, { roomId, groupId }, 'group_session_started');
  const place = async (who: Account) => {
    const [n] = (await list(who)).notifications;
    return [n.room?.title ?? null, n.group?.name ?? null];
  };
  expect(await place(kicked)).toEqual(['Secret', null]);
  expect(await place(invited)).toEqual([null, 'Graph club']);
  expect(await place(leaver)).toEqual(['Graph club', 'Graph club']);
  const member = (who: Account, action: string) =>
    api.patch('/api/rooms/' + plain + '/members/' + who.user.id).set(owner.auth).send({ action }).expect(200);
  await member(kicked, 'kick');
  await member(banned, 'ban');
  await db.query("UPDATE room_members SET member_status='left' WHERE room_id=$1 AND user_id=$2", [plain, left.user.id]);
  await api.post(gurl(groupId, '/leave')).set(leaver.auth).expect(200);
  await db.query(`INSERT INTO room_members(room_id,user_id,member_status) VALUES($1,$2,'banned')
    ON CONFLICT (room_id,user_id) DO UPDATE SET member_status='banned'`, [roomId, groupBanned.user.id]);
  await db.query("UPDATE study_rooms SET title='Renamed' WHERE id=ANY($1)", [[plain, roomId]]);
  for (const who of [kicked, banned, left, leaver]) expect(await place(who)).toEqual([null, null]);
  expect(await place(groupBanned)).toEqual([null, 'Graph club']);
  // The host still enters, also after closing.
  await insert(owner, 1, { roomId: plain });
  await api.post('/api/rooms/' + plain + '/close').set(owner.auth).expect(200);
  expect((await list(owner)).notifications.find(n => n.room)?.room).toMatchObject({ id: plain, title: 'Renamed' });
});

test('a deleted actor is null, a deleted message keeps only its id, a deleted account takes its own', async () => {
  const s = await discussion(2);
  const [host, member, actor] = s.tabs;
  await settle(...s.tabs);
  const messageId = await s.mention(actor, member.who);
  const kept = await s.mention(actor, member.who);
  await s.mention(member, actor.who);
  await settle(...s.tabs);
  await host.send('message:delete', { roomId: s.roomId, sessionId: s.sessionId, messageId });
  const before = (await list(member.who)).notifications;
  expect(before).toMatchObject([{ messageId: kept }, { messageId, actor: { userId: actor.who.user.id } }]);
  expect(Object.keys(before[0]).sort()).toEqual(['actor', 'boardQuestionId', 'createdAt', 'group', 'id', 'isRead',
    'messageId', 'noteId', 'questionId', 'room', 'type']);
  await api.delete('/api/users/me').set(actor.who.auth).send({ password: 'password' }).expect(200);
  // The account takes its already deleted message with it; the other stays, without an actor.
  expect((await list(member.who)).notifications).toMatchObject([{ type: 'mention', actor: null, messageId: kept }]);
  const left = (await db.query('SELECT n::text AS line FROM notifications n')).rows.map(r => r.line).join('\n');
  expect(left).not.toContain(actor.who.user.id);
});

test('the export holds type, dates and settings of my notifications, and nothing of others', async () => {
  const me = await register(), other = await register();
  const [first] = await insert(me, 1, { actor: other.user.id });
  await insert(me, 1, {}, 'group_invited');
  await insert(other, 1);
  await api.post(url + '/read').set(me.auth).send({ ids: [first] }).expect(200);
  await api.put(url + '/settings').set(me.auth).send({ mention: false }).expect(200);
  const { body } = await api.get('/api/users/me/export').set(me.auth).expect(200);
  expect(body.notifications.settings).toEqual({ ...defaults, mention: false });
  expect(body.notifications.items).toHaveLength(2);
  expect(body.notifications.items).toEqual(expect.arrayContaining([
    { type: 'mention', createdAt: iso, readAt: iso }, { type: 'group_invited', createdAt: iso, readAt: null },
  ]));
});

test('the number of queries is the same for 2 and 20', async () => {
  const count = async (n: number) => {
    const me = await register();
    for (let i = 0; i < n; i++) {
      const owner = await register();
      const { id: groupId } = await createGroup(owner);
      await api.post(gurl(groupId, '/room')).set(owner.auth).expect(201);
      const roomId = (await db.query('SELECT id FROM study_rooms WHERE group_id=$1', [groupId])).rows[0].id;
      await db.query('INSERT INTO group_members(group_id,user_id) VALUES($1,$2)', [groupId, me.user.id]);
      await insert(me, 1, { actor: owner.user.id, roomId, groupId }, 'group_session_started');
    }
    const spy = vi.spyOn(pg.Client.prototype, 'query');
    try {
      const page = await list(me);
      expect(page.notifications).toHaveLength(n);
      for (const item of page.notifications) expect([item.actor, item.room, item.group]).not.toContain(null);
      return spy.mock.calls.filter(c => !/domain_events|pomodoro|session_participants/i.test(String((c as unknown[])[0]))).length;
    } finally { spy.mockRestore(); }
  };
  expect(await count(20)).toBe(await count(2));
});
