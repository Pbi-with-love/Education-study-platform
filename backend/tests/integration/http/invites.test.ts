import { expect, test } from 'vitest';
import { api, createRoom, db, error, iso, register, str, createAndVacate, vacate } from '../../helpers/fixtures.ts';

type Account = Awaited<ReturnType<typeof register>>;
const create = (user: Account, id: string) => api.post('/api/rooms/' + id + '/invites').set(user.auth);
const access = (user: Account, id: string) => api.get('/api/rooms/' + id + '/access').set(user.auth);
const revoke = (user: Account, id: string) => api.delete('/api/invites/' + id).set(user.auth);
const join = (user: Account, id: string, inviteCode: unknown) =>
  api.post('/api/rooms/' + id + '/join').set(user.auth).send({ inviteCode });
const expire = (id: string) =>
  db.query('UPDATE room_invites SET expires_at=clock_timestamp() WHERE id=$1', [id]);

test('reusable seven-day invites and membership surviving expiration', async () => {
  const host = await register();
  const room = await createRoom(host, undefined, { visibility: 'private' });
  const a = (await create(host, room.id).expect(201)).body;
  expect(a).toEqual({ ok: true, invite: { id: str, code: str, expiresAt: iso } });
  const b = (await create(host, room.id).expect(201)).body.invite;
  for (const invite of [a.invite, b]) {
    expect(/^[\w-]{22}$/.test(invite.code)).toBe(true);
    const row = (await db.query(
      "SELECT created_by, expires_at-created_at=interval '7 days' AS week FROM room_invites WHERE id=$1",
      [invite.id],
    )).rows[0];
    expect(row).toEqual({ created_by: host.user.id, week: true });
  }
  expect(a.invite.code === b.code).toBe(false);
  expect((await access(host, room.id)).body.invites).toEqual([b, a.invite]);
  const guest = await register();
  for (const user of [guest, await register()]) await join(user, room.id, b.code).expect(200);
  await expire(b.id);
  await api.post('/api/rooms/' + room.id + '/join').set(guest.auth).expect(200);
  for (const user of [host, guest]) await join(user, room.id, 'bad').expect(200);
  await vacate(guest);
  await join(guest, (await createAndVacate(await register())).id, 'bad').expect(200);
  for (const bad of [false, 'x'.repeat(65)]) await join(guest, room.id, bad).expect(400);
});

test('all invalid invites give one refusal, no writes, and revocation preserves its time', async () => {
  const host = await register();
  const guest = await register();
  const { id } = await createRoom(host, undefined, { visibility: 'private' });
  const expired = (await create(host, id).expect(201)).body.invite;
  const revoked = (await create(host, id)).body.invite;
  await vacate(host);
  const other = (await create(host, (await createRoom(host)).id)).body.invite;
  await expire(expired.id);
  const time = async () => (await db.query(
    'SELECT revoked_at::text AS stamp FROM room_invites WHERE id=$1', [revoked.id],
  )).rows[0].stamp;
  await revoke(host, revoked.id).expect(200, { ok: true });
  const first = await time();
  expect(first).toEqual(str);
  await revoke(host, revoked.id).expect(200);
  expect(await time()).toEqual(first);
  expect((await access(host, id)).body.invites).toEqual([]);
  const counts = async () => (await db.query(`SELECT
    (SELECT count(*) FROM room_members) AS members,
    (SELECT count(*) FROM room_sessions) AS sessions,
    (SELECT count(*) FROM session_participants) AS attendance`)).rows;
  const before = await counts();
  for (const code of ['', 'unknown', expired.code, revoked.code, other.code]) {
    await join(guest, id, code).expect(403, error('This invite is no longer valid.', 'INVITE_INVALID'));
    expect(await counts()).toEqual(before);
  }
});

test('valid code respects capacity and bans', async () => {
  const host = await register();
  const { id } = await createRoom(host, undefined, { visibility: 'private', maxCapacity: 2 });
  const { code } = (await create(host, id).expect(201)).body.invite;
  const user = await register();
  await join(user, id, code).expect(200);
  expect((await join(await register(), id, code).expect(409)).body.code).toBe('ROOM_FULL');
  await api.patch('/api/rooms/' + id + '/members/' + user.user.id).set(host.auth).send({ action: 'ban' }).expect(200);
  expect((await join(user, id, code).expect(403)).body.code).toBe('BANNED');
});

test('only host and active moderators manage invites, until close', async () => {
  const host = await register();
  const member = await register();
  const { id } = await createRoom(host);
  await join(member, id, 'bad').expect(200);
  const invite = (await create(host, id).expect(201)).body.invite;
  const commands = (user: Account) => [create(user, id), access(user, id), revoke(user, invite.id)];
  for (const req of commands(member)) expect((await req.expect(403)).body.code).toBe('NOT_MODERATOR');
  await api.patch('/api/rooms/' + id + '/members/' + member.user.id).set(host.auth).send({ role: 'moderator' }).expect(200);
  await create(member, id).expect(201);
  await access(member, id).expect(200);
  await revoke(member, invite.id).expect(200);
  await revoke(host, crypto.randomUUID()).expect(404, error('Invite not found.', 'INVITE_NOT_FOUND'));
  await revoke(host, 'invalid').expect(400);
  await api.post('/api/rooms/' + id + '/close').set(host.auth).expect(200);
  for (const req of commands(host)) expect((await req.expect(409)).body.code).toBe('ROOM_CLOSED');
});
