import { beforeEach, expect, test, vi } from 'vitest';
import type { MediaParticipant, MediaTarget } from '../../../src/modules/media/index.ts';
import { runJob } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl } from '../../helpers/groups.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

const { provider, rooms, issued } = vi.hoisted(() => {
  const rooms = new Map<string, Map<string, MediaParticipant>>();
  const issued = new Map<string, MediaTarget>();
  return { rooms, issued, provider: {
    createRoom: vi.fn(async (room: string) => { rooms.set(room, new Map()); }),
    issueJoinCredential: vi.fn(async (target: MediaTarget) => {
      const token = crypto.randomUUID();
      issued.set(token, target);
      return { url: 'ws://127.0.0.1:7880', token, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    }),
    setPermissions: vi.fn(async (_target: MediaTarget, _permissions: object) => {}),
    listParticipants: vi.fn(async (room: string) => [...(rooms.get(room)?.values() ?? [])]),
    removeParticipant: vi.fn(async (room: string, identity: string) => { rooms.get(room)?.delete(identity); }),
    deleteRoom: vi.fn(async (room: string) => { rooms.delete(room); }),
    roomExists: vi.fn(async (room: string) => rooms.has(room)),
  } };
});

vi.mock('../../../src/main/start.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../src/main/start.ts')>();
  return { startServer: (...args: Parameters<typeof original.startServer>) =>
    Reflect.apply(original.startServer, undefined, [...args.slice(0, 3), provider]) };
});

beforeEach(() => {
  vi.clearAllMocks();
  issued.clear();
});

type Tab = Awaited<ReturnType<typeof connect>>;
const send = (tab: Tab, event: string, body: object) => tab.timeout(1400).emitWithAck(event, body);
const request = () => ({ requestId: crypto.randomUUID() });

async function fixture() {
  const [owner, member, viewer] = await Promise.all([register(), register(), register()]);
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const path = '/api/rooms/' + roomId;
  await api.post(path + '/join').set(member.auth).expect(200);
  const [host, seat, watch] = await Promise.all([owner, member, viewer].map(user => connect(user.token)));
  const joinRoom = (tab: Tab, lurk = false) => send(tab, 'room:join', { roomId, lurk });
  for (const [tab, lurk] of [[host, false], [seat, false], [watch, true]] as const)
    expect(await joinRoom(tab, lurk)).toMatchObject({ ok: true });
  const join = (tab: Tab, id = request()) => send(tab, 'media:join', { roomId, ...id });
  const grant = async (tab: Tab) => {
    const ack = await join(tab);
    expect(ack).toMatchObject({ ok: true, data: { grantId: expect.any(String), mediaEpoch: expect.any(Number) } });
    return ack.data;
  };
  return { roomId, sessionId, path, owner, member, host, seat, watch, joinRoom, join, grant };
}

function target(credential: { token: string }) {
  const value = issued.get(credential.token);
  if (!value) throw Error('Expected a simulated provider credential');
  return value;
}

function providerJoin(value: MediaTarget) {
  const participant = { identity: value.identity, sid: crypto.randomUUID(), tracks: [] };
  rooms.get(value.room)?.set(value.identity, participant);
  return participant;
}

async function joined(call: { token: string; screen?: { token: string } }) {
  const endpoints = [target(call), ...(call.screen ? [target(call.screen)] : [])];
  for (const endpoint of endpoints) providerJoin(endpoint);
  await runJob('media');
  return endpoints;
}

function present(endpoint: MediaTarget) {
  return rooms.get(endpoint.room)?.get(endpoint.identity);
}

test('leaving a sibling control tab preserves the active call and attendance', async () => {
  const { roomId, sessionId, member, seat, joinRoom, join } = await fixture();
  const sibling = await connect(member.token);
  expect(await joinRoom(sibling)).toMatchObject({ ok: true });
  const id = request();
  const first = await join(seat, id);
  expect(first).toMatchObject({ ok: true });
  const endpoints = await joined(first.data);
  const revoked = vi.fn();
  seat.on('media:revoked', revoked);
  expect(await send(sibling, 'room:leave', { roomId })).toEqual({ ok: true, data: { state: 'still_seated' } });
  await runJob('media');
  expect(await join(seat, id)).toEqual(first);
  expect(revoked).not.toHaveBeenCalled();
  expect(endpoints.every(present)).toBe(true);
  expect((await db.query('SELECT 1 FROM session_participants WHERE session_id=$1 AND user_id=$2 AND left_at IS NULL',
    [sessionId, member.user.id])).rowCount).toBe(1);
});

test('preview lock preserves the seated screen instance before, during and after AV renewal', async () => {
  const { roomId, host, watch, grant } = await fixture();
  const original = await grant(host);
  const [av, screen] = await joined(original);
  const instance = present(screen);
  expect(instance).toBeDefined();
  await grant(watch);
  const renewal = waitFor(host, 'media:rejoin');
  const revoked = vi.fn();
  host.on('media:revoked', revoked);
  expect(await send(host, 'room:preview:set', { roomId, ...request(), enabled: false }))
    .toMatchObject({ ok: true, data: { pending: false } });
  expect(await renewal).toMatchObject({ grantId: original.grantId, nextMediaEpoch: original.mediaEpoch + 1 });
  expect(rooms.has(av.room)).toBe(false);
  await runJob('media');
  expect(present(screen)).toBe(instance);
  const next = await grant(host);
  expect(next.grantId).not.toBe(original.grantId);
  expect(target(next).room).not.toBe(av.room);
  expect(target(next.screen)).toEqual(screen);
  await runJob('media');
  expect(present(screen)).toBe(instance);
  expect(provider.removeParticipant).not.toHaveBeenCalledWith(screen.room, screen.identity);
  expect(revoked).not.toHaveBeenCalled();
  expect(await send(host, 'media:leave', { roomId, ...request(), grantId: next.grantId, mediaEpoch: next.mediaEpoch }))
    .toMatchObject({ ok: true, data: { status: 'stopped' } });
  expect(present(screen)).toBeUndefined();
});

test('disconnecting the call tab revokes both lanes before another tab can explicitly take over', async () => {
  const { roomId, member, seat, joinRoom, join, grant } = await fixture();
  const first = await grant(seat);
  const endpoints = await joined(first);
  const sibling = await connect(member.token);
  expect(await joinRoom(sibling)).toMatchObject({ ok: true });
  expect(await join(sibling)).toMatchObject({ code: 'MEDIA_IN_USE' });
  const rejoin = vi.fn();
  sibling.on('media:rejoin', rejoin);
  seat.disconnect();
  await vi.waitFor(() => expect(endpoints.every(endpoint => !present(endpoint))).toBe(true));
  expect(rejoin).not.toHaveBeenCalled();
  const next = await grant(sibling);
  expect(next.grantId).not.toBe(first.grantId);
  expect(await send(sibling, 'media:leave', { roomId, ...request(), grantId: first.grantId, mediaEpoch: first.mediaEpoch }))
    .toMatchObject({ code: 'INVALID_STATE' });
});

test('an explicit call leave allows a sibling tab to take over without leaving the seat', async () => {
  const { roomId, member, seat, joinRoom, join, grant } = await fixture();
  const sibling = await connect(member.token);
  expect(await joinRoom(sibling)).toMatchObject({ ok: true });
  const first = await grant(seat);
  const endpoints = await joined(first);
  expect(await join(sibling)).toMatchObject({ code: 'MEDIA_IN_USE' });
  expect(await send(seat, 'media:leave', { roomId, ...request(), grantId: first.grantId, mediaEpoch: first.mediaEpoch }))
    .toMatchObject({ ok: true, data: { status: 'stopped' } });
  expect(endpoints.every(endpoint => !present(endpoint))).toBe(true);
  expect((await grant(sibling)).grantId).not.toBe(first.grantId);
  expect(await join(seat)).toMatchObject({ code: 'MEDIA_IN_USE' });
});

test('changing a member role revokes the existing media grant while preserving the seat', async () => {
  const { owner, member, seat, path, sessionId, join, grant } = await fixture();
  const id = request();
  const first = await join(seat, id);
  expect(first).toMatchObject({ ok: true });
  const endpoints = await joined(first.data);
  await api.patch(path + '/members/' + member.user.id).set(owner.auth).send({ role: 'moderator' }).expect(200);
  await vi.waitFor(() => expect(endpoints.every(endpoint => !present(endpoint))).toBe(true));
  expect(await join(seat, id)).toMatchObject({ ok: false });
  expect((await db.query('SELECT 1 FROM session_participants WHERE session_id=$1 AND user_id=$2 AND left_at IS NULL',
    [sessionId, member.user.id])).rowCount).toBe(1);
  expect((await grant(seat)).grantId).not.toBe(first.data.grantId);
});

test.each(['suspension', 'deletion'])('%s revokes the account call and closes its socket', async action => {
  const { member, seat, grant } = await fixture();
  const endpoints = await joined(await grant(seat));
  const disconnected = waitFor(seat, 'disconnect');
  if (action === 'suspension') {
    const admin = await register();
    await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
    await api.put('/api/admin/users/' + member.user.id + '/suspension').set(admin.auth)
      .send({ reason: 'Local lifecycle fixture', until: null }).expect(200);
  } else {
    await api.delete('/api/users/me').set(member.auth).send({ password: 'password' }).expect(200);
  }
  await disconnected;
  await vi.waitFor(() => expect(endpoints.every(endpoint => !present(endpoint))).toBe(true));
});

test('leaving group membership revokes a seated call and removes room access', async () => {
  const owner = await register();
  const group = await createGroup(owner, 'Media group');
  const member = await addMember(group.id, owner);
  const { room } = (await api.post(gurl(group.id, '/room')).set(owner.auth).expect(201)).body;
  const roomId = room.id;
  for (const account of [owner, member])
    await api.post('/api/rooms/' + roomId + '/join').set(account.auth).expect(200);
  const host = await connect(owner.token);
  const seat = await connect(member.token);
  for (const tab of [host, seat]) expect(await send(tab, 'room:join', { roomId })).toMatchObject({ ok: true });
  const ack = await send(seat, 'media:join', { roomId, ...request() });
  expect(ack).toMatchObject({ ok: true });
  const endpoints = await joined(ack.data);
  const removed = waitFor(seat, 'member:removed');
  await api.delete(gurl(group.id, '/members/' + member.user.id)).set(owner.auth).expect(200);
  expect(await removed).toMatchObject({ roomId, reason: 'left_group' });
  await vi.waitFor(() => expect(endpoints.every(endpoint => !present(endpoint))).toBe(true));
  expect(await send(seat, 'media:join', { roomId, ...request() })).toMatchObject({ code: 'NOT_IN_ROOM' });
});

test('the last seat departure ends the session and deletes both rooms including Watch access', async () => {
  const { roomId, sessionId, host, seat, watch, grant, join } = await fixture();
  const endpoints = await joined(await grant(host));
  await joined(await grant(watch));
  expect(await send(seat, 'room:leave', { roomId })).toEqual({ ok: true, data: { state: 'released' } });
  const ended = waitFor(watch, 'session:ended');
  expect(await send(host, 'room:leave', { roomId })).toEqual({ ok: true, data: { state: 'released' } });
  expect(await ended).toEqual({ roomId, sessionId });
  await vi.waitFor(() => expect(endpoints.every(endpoint => !rooms.has(endpoint.room))).toBe(true));
  expect(await join(watch)).toMatchObject({ ok: false });
});
