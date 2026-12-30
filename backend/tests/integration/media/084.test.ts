import { beforeEach, expect, test, vi } from 'vitest';
import type { MediaParticipant, MediaTarget } from '../../../src/modules/media/index.ts';
import { restart, runJob } from '../../helpers/boot.ts';
import { api, createRoom, register } from '../../helpers/fixtures.ts';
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
  const change = (action: 'kick' | 'ban') => api.patch(path + '/members/' + member.user.id)
    .set(owner.auth).send({ action }).expect(200);
  return { roomId, sessionId, path, owner, member, host, seat, watch, joinRoom, join, grant, change };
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

test('joins explicitly on a ready tab, validates requests and issues only the permitted rooms', async () => {
  const { roomId, member, host, seat, watch, joinRoom, join, grant } = await fixture();
  const other = await connect(member.token);
  expect(await join(other)).toMatchObject({ code: 'NOT_IN_ROOM' });
  expect(await send(host, 'media:join', { roomId, ...request(), role: 'seated' })).toMatchObject({ code: 'INVALID_INPUT' });
  const id = request();
  const first = await join(seat, id);
  expect(first).toMatchObject({ ok: true });
  expect(await join(seat, id)).toEqual(first);
  expect(await joinRoom(other)).toMatchObject({ ok: true });
  expect(await join(other, id)).toMatchObject({ code: 'INVALID_STATE' });
  expect(await join(other)).toMatchObject({ code: 'MEDIA_IN_USE' });
  const viewer = await grant(watch);
  expect(viewer).not.toHaveProperty('screen');
  expect(target(viewer).room).toBe(target(first.data).room);
  expect(target(first.data.screen).room).not.toBe(target(viewer).room);
  expect(target(viewer).role).toBe('watch');
  expect(provider.setPermissions).not.toHaveBeenCalled();
  providerJoin(target(viewer));
  await runJob('media');
  expect(provider.setPermissions).toHaveBeenCalledWith(target(viewer), { canSubscribe: true, sources: [] });
});

test('leave invalidates the grant, confirms both participant removals and permits a fresh call', async () => {
  const { roomId, seat, grant } = await fixture();
  const call = await grant(seat);
  for (const value of [target(call), target(call.screen)]) providerJoin(value);
  const leave = { roomId, ...request(), grantId: call.grantId, mediaEpoch: call.mediaEpoch };
  const stopped = await send(seat, 'media:leave', leave);
  expect(stopped).toMatchObject({ ok: true, data: { status: 'stopped' } });
  expect(await send(seat, 'media:leave', leave)).toEqual(stopped);
  expect(rooms.get(target(call).room)?.has(target(call).identity)).toBe(false);
  expect(rooms.get(target(call.screen).room)?.has(target(call.screen).identity)).toBe(false);
  expect((await grant(seat)).grantId).not.toBe(call.grantId);
});

test.each(['kick', 'ban'] as const)('%s deletes both rooms before private renewal and applies its own entry policy', async action => {
  const { roomId, sessionId, path, member, host, seat, watch, joinRoom, join, grant, change } = await fixture();
  const survivor = await grant(host);
  const removed = await grant(seat);
  const old = [target(removed).room, target(removed.screen).room];
  const ineligible = vi.fn();
  seat.on('media:rejoin', ineligible);
  watch.on('media:rejoin', ineligible);
  expect(await send(host, 'room:phase:set', { roomId, phase: 'DISCUSSION' })).toEqual({ ok: true });
  const rejoin = waitFor(host, 'media:rejoin');
  await change(action);
  expect(await rejoin).toEqual({ roomId, grantId: survivor.grantId, mediaEpoch: survivor.mediaEpoch,
    nextMediaEpoch: survivor.mediaEpoch + 1 });
  expect(ineligible).not.toHaveBeenCalled();
  expect(await join(seat)).toMatchObject({ code: 'NOT_IN_ROOM' });
  const renewed = await grant(host);
  const deletionOrder = provider.deleteRoom.mock.invocationCallOrder;
  expect(provider.deleteRoom.mock.calls.map(([room]) => room)).toEqual(expect.arrayContaining(old));
  expect(Math.max(...deletionOrder)).toBeLessThan(provider.createRoom.mock.invocationCallOrder.at(-2)!);
  expect([target(renewed).room, target(renewed.screen).room].every(room => !old.includes(room))).toBe(true);
  expect(await send(host, 'chat:send', { roomId, sessionId, body: 'Still studying' })).toMatchObject({ ok: true });
  await api.post(path + '/join').set(member.auth).expect(action === 'kick' ? 200 : 403);
  if (action === 'kick') {
    expect(await joinRoom(seat)).toMatchObject({ ok: true });
    expect((await grant(seat)).grantId).not.toBe(removed.grantId);
  }
});

test('a provider join immediately before deletion cannot carry permissions into the next epoch', async () => {
  const { host, seat, grant, change } = await fixture();
  const survivor = await grant(host);
  const revoked = await grant(seat);
  const oldTarget = target(revoked);
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const inject = vi.fn(async (room: string) => {
    providerJoin(oldTarget);
    entered.resolve();
    await finish.promise;
    rooms.delete(room);
  });
  provider.deleteRoom.mockImplementationOnce(inject);
  const renewal = waitFor(host, 'media:rejoin');
  const removal = change('kick').then();
  try {
    await Promise.race([entered.promise, removal.then(() => entered.promise), new Promise((_, reject) =>
      setTimeout(() => reject(Error('Deletion never started')), 1600))]);
    await runJob('media');
    expect(provider.setPermissions).not.toHaveBeenCalledWith(oldTarget, expect.anything());
  } finally { finish.resolve(); }
  await removal;
  await renewal;
  const fresh = await grant(host);
  expect(target(fresh).room).not.toBe(target(survivor).room);
  expect(rooms.has(oldTarget.room)).toBe(false);
});

test('preview lock starts AV deletion while subscribe update is in flight and keeps the separate screen room', async () => {
  const { roomId, host, watch, grant } = await fixture();
  const survivor = await grant(host);
  const revoked = await grant(watch);
  providerJoin(target(revoked));
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  provider.setPermissions.mockImplementationOnce(async () => { entered.resolve(); await finish.promise; });
  const tick = runJob('media');
  const renewal = waitFor(host, 'media:rejoin');
  void renewal.catch(() => {});
  try {
    await Promise.race([entered.promise, tick.then(() => { throw Error('Provider update never started'); })]);
    expect(await send(host, 'room:preview:set', { roomId, ...request(), enabled: false })).toMatchObject({ ok: true });
    expect(provider.deleteRoom).toHaveBeenCalledWith(target(revoked).room);
    expect(provider.deleteRoom).not.toHaveBeenCalledWith(target(survivor.screen).room);
  } finally { finish.resolve(); await tick; }
  await renewal;
});

test('restart cleans up previously created provider rooms before making subsequent grants', async () => {
  const { host, grant } = await fixture();
  const previous = await grant(host);
  const old = [target(previous).room, target(previous.screen).room];
  await restart();
  await runJob('media');
  for (const room of old) expect(rooms.has(room)).toBe(false);
});

test('unconfirmed deletion quarantines the epoch and retries before renewal', async () => {
  const { host, seat, join, grant, change } = await fixture();
  const survivor = await grant(host);
  await grant(seat);
  const old = target(survivor).room;
  provider.deleteRoom.mockImplementationOnce(async () => {});
  const received = vi.fn();
  host.on('media:rejoin', received);
  await change('ban');
  expect(await join(host)).toMatchObject({ code: 'MEDIA_UNAVAILABLE' });
  expect(received).not.toHaveBeenCalled();
  await runJob('media');
  expect(rooms.has(old)).toBe(false);
  await vi.waitFor(() => expect(received).toHaveBeenCalledOnce());
  expect((await grant(host)).mediaEpoch).toBe(survivor.mediaEpoch + 1);
});
