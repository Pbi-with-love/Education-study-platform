import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { client, connect, waitFor } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';
import { addMember, createGroup, gurl } from '../../helpers/groups.ts';

async function scene() {
  const owner = await register(), group = await createGroup(owner, 'Night owls'), member = await addMember(group.id, owner);
  const admin = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
  return { owner, group, member, admin };
}
/** Every row of every table but the admin log. */
async function everything() {
  const tables = (await db.query(`SELECT quote_ident(tablename) AS name FROM pg_tables
    WHERE schemaname='public' AND tablename<>'admin_actions' ORDER BY 1`)).rows;
  const all: Record<string, string[]> = {};
  for (const { name } of tables)
    all[name] = (await db.query(`SELECT to_jsonb(t)::text AS line FROM ${name} t ORDER BY 1`)).rows.map(row => row.line);
  return all;
}

test("an admin's room pass in a group room: silent entry only, no writes, nothing of the group", async () => {
  const { owner, group, admin } = await scene();
  const { room } = (await api.post(gurl(group.id, '/room')).set(owner.auth).expect(201)).body;
  await api.post(gurl(group.id, '/messages')).set(owner.auth)
    .send({ body: 'group secret', clientMessageId: crypto.randomUUID() }).expect(201);
  await api.post('/api/rooms/' + room.id + '/join').set(owner.auth).expect(200);
  const host = await connect(owner.token);
  expect(await host.timeout(5000).emitWithAck('room:join', { roomId: room.id })).toMatchObject({ ok: true });
  await api.post('/api/admin/rooms/' + room.id + '/entry').set(admin.auth).send({ reason: 'review' }).expect(201);
  await drain();
  const before = await everything();
  const roomPath = '/api/rooms/' + room.id;
  expect((await api.post(roomPath + '/join').set(admin.auth).send({ silent: false }).expect(403)).body.code)
    .toBe('INVITE_REQUIRED');
  await api.post(roomPath + '/join').set(admin.auth).send({ silent: true }).expect(200);
  for (const rest of ['', '/room', '/messages', '/week'])
    expect((await api.get(gurl(group.id, rest)).set(admin.auth).expect(404)).body.code).toBe('GROUP_NOT_FOUND');
  expect((await api.post(gurl(group.id, '/room')).set(admin.auth).expect(404)).body.code).toBe('GROUP_NOT_FOUND');
  const tab = await connect(admin.token), ask = (event: string, data: object) => tab.timeout(5000).emitWithAck(event, data);
  const joined = await ask('room:join', { roomId: room.id, lurk: true });
  expect(joined).toMatchObject({ ok: true, data: { isLurker: true, messages: [] } });
  expect(JSON.stringify(joined)).not.toContain('group secret');
  const ids = { roomId: room.id, sessionId: joined.data.sessionId };
  expect(await ask('chat:send', { ...ids, body: 'x', clientMessageId: crypto.randomUUID() }))
    .toMatchObject({ ok: false, code: 'READ_ONLY' });
  expect(await ask('goal:set', { ...ids, goals: [{ text: 'x' }] })).toMatchObject({ ok: false, code: 'READ_ONLY' });
  expect((await api.post('/api/reports').set(admin.auth)
    .send({ roomId: room.id, targetType: 'user', targetId: owner.user.id, reason: 'x' }).expect(403)).body.code)
    .toBe('INVITE_REQUIRED');
  await ask('room:leave', ids);
  await drain();
  expect(await everything()).toEqual(before);
});

test('a suspended group member cannot open the group room', async () => {
  const { group, member, admin } = await scene();
  const tab = await connect(member.token);
  const gone = waitFor(tab, 'disconnect');
  await api.put('/api/admin/users/' + member.user.id + '/suspension').set(admin.auth)
    .send({ reason: 'test', until: null }).expect(200);
  await gone;
  expect((await api.post(gurl(group.id, '/room')).set(member.auth).expect(403)).body.code).toBe('SUSPENDED');
  expect((await db.query('SELECT 1 FROM study_rooms WHERE group_id=$1', [group.id])).rowCount).toBe(0);
});

test('a suspended group member cannot enter a room that is open', async () => {
  const { owner, group, member, admin } = await scene();
  const { room } = (await api.post(gurl(group.id, '/room')).set(owner.auth).expect(201)).body;
  await api.put('/api/admin/users/' + member.user.id + '/suspension').set(admin.auth)
    .send({ reason: 'test', until: null }).expect(200);
  for (const call of [api.post('/api/rooms/' + room.id + '/join'), api.get('/api/rooms/' + room.id + '/preview'),
    api.get('/api/rooms/' + room.id + '/messages'), api.get(gurl(group.id, '/room'))])
    expect((await call.set(member.auth).expect(403)).body.code).toBe('SUSPENDED');
  expect(await waitFor(client(member.token), 'connect_error')).toMatchObject({ data: { code: 'SUSPENDED' } });
  expect((await db.query('SELECT 1 FROM session_participants WHERE user_id=$1', [member.user.id])).rowCount).toBe(0);
});
