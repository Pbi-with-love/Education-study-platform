import { expect, test } from 'vitest';
import { api, createRoom, db, register, vacate } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';

type Account = Awaited<ReturnType<typeof register>>;
async function scene() {
  const host = await register(), member = await register(), mod = await register(), viewer = await register();
  const { id: roomId, activeSessionId } = await createRoom(host);
  const path = '/api/rooms/' + roomId;
  for (const who of [member, mod]) await api.post(path + '/join').set(who.auth).expect(200);
  await api.patch(path + '/members/' + mod.user.id).set(host.auth).send({ role: 'moderator' }).expect(200);
  const params = [roomId, activeSessionId, member.user.id];
  const message = (await db.query(`INSERT INTO room_messages(room_id,session_id,sender_user_id,body,message_type)
    VALUES($1,$2,$3,'message text','text') RETURNING id`, params)).rows[0].id;
  const question = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
    VALUES($1,$2,$3,'question text',false) RETURNING id`, params)).rows[0].id;
  const post = (who: Account, targetType: string, targetId: string, reason = 'first', room = roomId) =>
    api.post('/api/reports').set(who.auth).send({ roomId: room, targetType, targetId, reason });
  const list = (who: Account) => api.get(path + '/reports').set(who.auth);
  return { host, member, mod, viewer, roomId, path, message, question, post, list };
}

test('copies before and after deletion, repeat keeps first, list roles and self exclusion', async () => {
  const { host, member, mod, viewer, message, question, post, list } = await scene();
  for (const [type, id] of [['question', question], ['message', message], ['user', host.user.id]]) {
    expect((await post(viewer, type, id).expect(201)).body).toEqual({ ok: true });
    expect((await post(viewer, type, id, 'second').expect(200)).body).toEqual({ ok: true });
  }
  await db.query('UPDATE questions SET deleted_at=clock_timestamp() WHERE id=$1', [question]);
  await db.query('UPDATE room_messages SET deleted_at=clock_timestamp() WHERE id=$1', [message]);
  const person = (who: Account) => ({ userId: who.user.id, username: who.user.username,
    displayName: who.user.displayName, avatarUrl: who.user.avatarUrl });
  const row = (targetType: string, targetId: string, content: string | null, reportedUser: object) => ({
    id: expect.any(String), createdAt: expect.any(String), targetType, targetId, reason: 'first', isAnonymous: false, content, reportedUser,
  });
  const visible = [row('message', message, 'message text', person(member)), row('question', question, 'question text', person(member))];
  expect((await list(host).expect(200)).body).toEqual({ ok: true, reports: visible });
  expect((await list(mod).expect(200)).body).toEqual({ ok: true, reports: [row('user', host.user.id, null, person(host)), ...visible] });
  for (const who of [member, viewer]) expect((await list(who).expect(403)).body.code).toBe('NOT_MODERATOR');
  await post(host, 'question', question).expect(201);
  await post(host, 'message', message).expect(201);
  expect((await list(host)).body.reports).toEqual([...visible, ...visible]);
});

test('target, reason, room and entry refusals', async () => {
  const { host, member, viewer, post, message, question } = await scene();
  const other = await createRoom(await register());
  for (const [type, id] of [['question', question], ['message', message], ['user', member.user.id]]) {
    expect((await post(member, type, id).expect(403)).body.code).toBe('INVALID_TARGET');
    expect((await post(viewer, type, id, 'reason', other.id).expect(404)).body.code)
      .toBe((type === 'user' ? 'MEMBER' : type.toUpperCase()) + '_NOT_FOUND');
  }
  for (const reason of ['', ' ', 'x'.repeat(501)]) await post(viewer, 'message', message, reason).expect(400);
  await vacate(host);
  const privateRoom = await createRoom(host, undefined, { visibility: 'private' });
  expect((await post(viewer, 'user', host.user.id, 'x', privateRoom.id).expect(403)).body.code).toBe('INVITE_REQUIRED');
  expect((await post(viewer, 'user', host.user.id, 'x', crypto.randomUUID()).expect(404)).body.code).toBe('ROOM_NOT_FOUND');
});

test('past members can report after leaving, ban and closure, once per room', async () => {
  const { host, member, viewer, post, roomId, path, message, question, list } = await scene();
  await db.query("UPDATE study_rooms SET visibility='private' WHERE id=$1", [roomId]);
  for (const [status, type, id] of [['left', 'message', message], ['banned', 'question', question]]) {
    await db.query(`INSERT INTO room_members(room_id,user_id,member_status) VALUES($1,$2,$3)
      ON CONFLICT(room_id,user_id) DO UPDATE SET member_status=EXCLUDED.member_status`, [roomId,viewer.user.id,status]);
    await post(viewer, type, id).expect(201);
  }
  await api.post(path + '/close').set(host.auth).expect(200);
  await post(viewer, 'user', host.user.id).expect(201);
  await post(viewer, 'user', host.user.id, 'x', (await createRoom(host)).id).expect(201);
  expect((await post(await register(), 'user', member.user.id).expect(409)).body.code).toBe('ROOM_CLOSED');
  expect((await list(host).expect(409)).body.code).toBe('ROOM_CLOSED');
});

test('eleventh report is limited per reporter and newest hundred are listed', async () => {
  const { host, member, viewer, roomId, post, list } = await scene();
  const { rows } = await db.query(`INSERT INTO room_messages(room_id,sender_user_id,body,message_type)
    SELECT $1,$2,i::text,'text' FROM generate_series(1,11)i RETURNING id`, [roomId,member.user.id]);
  for (const { id } of rows.slice(0,10)) await post(viewer, 'message', id, 'x'.repeat(500)).expect(201);
  expect((await post(viewer, 'message', rows[10].id).expect(429)).body.code).toBe('RATE_LIMITED');
  await post(host, 'message', rows[10].id).expect(201);
  await db.query(`INSERT INTO reports(room_id,target_type,target_id,reason,created_at)
    SELECT $1,'user',$2,i::text,clock_timestamp()-i*interval '1 minute' FROM generate_series(1,101)i`, [roomId,member.user.id]);
  const reports = (await list(host).expect(200)).body.reports;
  expect(reports).toHaveLength(100);
  expect(reports.at(-1).reason).toBe('89');
});

test('a live viewer by invite link can report while inside, and only then', async () => {
  const host = await register(), viewer = await register(), stranger = await register(), admin = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
  const { id: roomId } = await createRoom(host, undefined, { visibility: 'private' });
  const inviteCode = (await api.post('/api/rooms/' + roomId + '/invites').set(host.auth).expect(201)).body.invite.code;
  await api.post('/api/admin/rooms/' + roomId + '/entry').set(admin.auth).send({ reason: 'review' }).expect(201);
  const report = (who: Account) => api.post('/api/reports').set(who.auth)
    .send({ roomId, targetType: 'user', targetId: host.user.id, reason: 'x' });
  const refused = async (who: Account) => expect((await report(who).expect(403)).body.code).toBe('INVITE_REQUIRED');
  await refused(viewer);
  const tab = await connect(viewer.token), passed = await connect(admin.token);
  expect(await tab.timeout(5000).emitWithAck('room:join', { roomId, lurk: true, inviteCode })).toMatchObject({ ok: true });
  expect(await passed.timeout(5000).emitWithAck('room:join', { roomId, lurk: true })).toMatchObject({ ok: true });
  await report(viewer).expect(201);
  await refused(stranger);
  await refused(admin);
  expect(await tab.timeout(5000).emitWithAck('room:leave', { roomId })).toMatchObject({ ok: true });
  await refused(viewer);
});
