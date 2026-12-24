import { expect, test } from 'vitest';
import { api, createRoom, register } from '../../helpers/fixtures.ts';

type Account = Awaited<ReturnType<typeof register>>;
const patch = (user: Account, room: string, target: string, body: object) =>
  api.patch('/api/rooms/' + room + '/members/' + target).set(user.auth).send(body);
const person = ({ user }: Account) => ({
  userId: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl,
});

test.each(['public', 'private'])('kick, ban and unban in a %s room', async (visibility) => {
  const host = await register();
  const member = await register();
  const userId = member.user.id;
  const { id } = await createRoom(host, undefined, { visibility });
  const url = '/api/rooms/' + id;
  const { code } = (await api.post(url + '/invites').set(host.auth).expect(201)).body.invite;
  const join = () => api.post(url + '/join').set(member.auth);
  const enter = async () => {
    if (visibility === 'private') {
      expect((await join().expect(403)).body.code).toBe('INVITE_REQUIRED');
      await join().send({ inviteCode: code }).expect(200);
    } else await join().expect(200);
  };
  const change = (body: object, status: string, role = 'member') =>
    patch(host, id, userId, body).expect(200, { ok: true, member: { userId, role, status } });
  await enter();
  for (let i = 0; i < 2; i++) await change({ role: 'moderator' }, 'active', 'moderator');
  await change({ action: 'unban' }, 'active', 'moderator');
  await change({ action: 'kick' }, 'left');
  for (const body of [{ action: 'kick' }, { role: 'member' }])
    expect((await patch(host, id, userId, body).expect(404)).body.code).toBe('MEMBER_NOT_FOUND');
  await enter();
  await change({ action: 'kick' }, 'left');
  for (let i = 0; i < 2; i++) await change({ action: 'ban' }, 'banned');
  await patch(host, id, userId, { action: 'kick' }).expect(404);
  expect((await join().expect(403)).body.code).toBe('BANNED');
  for (let i = 0; i < 2; i++) await change({ action: 'unban' }, 'left');
  await enter();
});

test('moderator rights, protected targets and access panel', async () => {
  const host = await register();
  const mod = await register();
  const guest = await register();
  const { id } = await createRoom(host);
  const url = '/api/rooms/' + id;
  for (const user of [mod, guest]) {
    await api.post(url + '/join').set(user.auth).expect(200);
    await patch(host, id, user.user.id, { role: 'moderator' }).expect(200);
  }
  const invite = (await api.post(url + '/invites').set(mod.auth).expect(201)).body.invite;
  for (const target of [host, mod])
    expect((await patch(mod, id, target.user.id, { action: 'kick' }).expect(403)).body.code).toBe('INVALID_TARGET');
  expect((await patch(mod, id, guest.user.id, { role: 'member' }).expect(403)).body.code).toBe('NOT_HOST');
  const act = (action: string) => patch(mod, id, guest.user.id, { action }).expect(200);
  expect((await act('ban')).body.member.role).toBe('member');
  expect((await api.get(url + '/access').set(mod.auth).expect(200)).body).toEqual({
    ok: true, invites: [invite], moderators: [person(mod)], banned: [person(guest)],
  });
  await act('unban');
  await api.post(url + '/join').set(guest.auth).expect(200);
  await act('kick');
  await patch(host, id, mod.user.id, { role: 'member' }).expect(200);
  await api.post(url + '/invites').set(mod.auth).expect(403);
  expect((await api.get(url + '/access').set(host.auth)).body).toEqual({
    ok: true, invites: [invite], moderators: [], banned: [],
  });
});

test('invalid inputs and ordered errors', async () => {
  const host = await register();
  const outsider = await register();
  const { id } = await createRoom(host);
  const target = outsider.user.id;
  const ban = { action: 'ban' };
  for (const body of [{}, { ...ban, role: 'member' }, { role: 'host' }, { action: 'remove' }])
    expect((await patch(host, id, target, body).expect(400)).body.code).toBe('INVALID_INPUT');
  await patch(host, 'bad', target, ban).expect(400);
  await patch(host, id, 'bad', ban).expect(400);
  for (const body of [ban, { action: 'unban' }, { role: 'member' }, { action: 'kick' }])
    expect((await patch(host, id, target, body).expect(404)).body.code).toBe('MEMBER_NOT_FOUND');
  expect((await patch(outsider, crypto.randomUUID(), target, ban).expect(404)).body.code).toBe('ROOM_NOT_FOUND');
  expect((await patch(outsider, id, target, ban).expect(403)).body.code).toBe('NOT_MODERATOR');
  await api.post('/api/rooms/' + id + '/close').set(host.auth).expect(200);
  expect((await patch(outsider, id, target, ban).expect(409)).body.code).toBe('ROOM_CLOSED');
});
