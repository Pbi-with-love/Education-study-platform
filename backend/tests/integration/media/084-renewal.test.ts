import { beforeEach, expect, test, vi } from 'vitest';
import type { MediaParticipant, MediaTarget } from '../../../src/modules/media/index.ts';
import { runJob } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import pg from 'pg';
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

async function fixture(watcherMember = false) {
  const [owner, member, viewer] = await Promise.all([register(), register(), register()]);
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const path = '/api/rooms/' + roomId;
  await api.post(path + '/join').set(member.auth).expect(200);
  if (watcherMember) {
    const attempt = request();
    await api.post(path + '/join').set(viewer.auth).send(attempt).expect(200);
    await api.delete('/api/library/entries/' + attempt.requestId).set(viewer.auth).expect(200);
  }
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
  return { roomId, sessionId, path, owner, member, viewer, host, seat, watch, joinRoom, join, grant };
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

type Fixture = Awaited<ReturnType<typeof fixture>>;
async function rotateAv(f: Fixture & { watchGrant: { grantId: string; mediaEpoch: number } }, reason: 'preview' | 'watcher leave') {
  const renewal = waitFor(f.host, 'media:rejoin');
  void renewal.catch(() => {});
  if (reason === 'preview') {
    expect(await send(f.host, 'room:preview:set', { roomId: f.roomId, ...request(), enabled: false }))
      .toMatchObject({ ok: true, data: { pending: false } });
  } else {
    expect(await send(f.watch, 'media:leave', { roomId: f.roomId, ...request(), ...f.watchGrant }))
      .toMatchObject({ ok: true, data: { status: 'stopped' } });
  }
  return renewal;
}

async function liveFixture() {
  const f = await fixture();
  const hostGrant = await f.grant(f.host);
  const watch = await f.grant(f.watch);
  const watchGrant = { grantId: watch.grantId, mediaEpoch: watch.mediaEpoch };
  await joined(watch);
  return { ...f, hostGrant, watchGrant };
}

test.each(['preview', 'watcher leave'] as const)('%s allows one explicit screen reconnection and keeps a connected instance until then', async reason => {
  const f = await liveFixture();
  const [av, screen] = await joined(f.hostGrant);
  const first = present(screen);
  expect(first).toBeDefined();
  const revoked = vi.fn();
  f.host.on('media:revoked', revoked);
  await rotateAv(f, reason);
  expect(rooms.has(av.room)).toBe(false);
  const requestId = request();
  const renewedAck = await f.join(f.host, requestId);
  expect(renewedAck).toMatchObject({ ok: true });
  const renewed = renewedAck.data;
  expect(target(renewed.screen)).toEqual(screen);
  await runJob('media');
  expect(present(screen)).toBe(first);
  const second = providerJoin(screen);
  providerJoin(target(renewed));
  await runJob('media');
  expect(present(screen)).toBe(second);
  expect(provider.setPermissions.mock.calls.filter(([value]) => value.identity === screen.identity)).toHaveLength(2);
  expect(revoked).not.toHaveBeenCalled();

  expect(await f.join(f.host, requestId)).toEqual(renewedAck);
  const denied = waitFor(f.host, 'media:revoked');
  void denied.catch(() => {});
  providerJoin(screen);
  await runJob('media');
  expect(await denied).toMatchObject({ grantId: renewed.grantId, pending: true });
  expect(rooms.has(screen.room)).toBe(false);
});

test('a different screen instance before explicit renewal is refused', async () => {
  const f = await liveFixture();
  const [, screen] = await joined(f.hostGrant);
  await rotateAv(f, 'preview');
  const denied = waitFor(f.host, 'media:revoked');
  void denied.catch(() => {});
  providerJoin(screen);
  await runJob('media');
  expect(await denied).toMatchObject({ grantId: f.hostGrant.grantId, pending: true });
  expect(rooms.has(screen.room)).toBe(false);
});

test('leaving before a renewed screen connects retains the room-deletion obligation', async () => {
  const f = await liveFixture();
  const [, screen] = await joined(f.hostGrant);
  await rotateAv(f, 'preview');
  rooms.get(screen.room)?.delete(screen.identity);
  const next = await f.grant(f.host);
  expect(await send(f.host, 'media:leave', { roomId: f.roomId, ...request(), grantId: next.grantId, mediaEpoch: next.mediaEpoch }))
    .toMatchObject({ ok: true, data: { status: 'stopped' } });
  expect(provider.deleteRoom).toHaveBeenCalledWith(screen.room);
  expect(rooms.has(screen.room)).toBe(false);
});

function holdPermission(endpoint: MediaTarget) {
  const entered = Promise.withResolvers<void>();
  const outcome = Promise.withResolvers<void>();
  const original = provider.setPermissions.getMockImplementation()!;
  provider.setPermissions.mockImplementation(async (target, permissions) => {
    if (target.identity === endpoint.identity) {
      entered.resolve();
      await outcome.promise;
    } else await original(target, permissions);
  });
  const tick = runJob('media');
  const waiting = Promise.race([entered.promise, tick.then(() => { throw Error('Permission update never started'); })]);
  return {
    waiting,
    async finish(ok: boolean) {
      if (ok) outcome.resolve();
      else outcome.reject(Error('Simulated permission failure'));
      await tick;
      provider.setPermissions.mockImplementation(original);
    },
  };
}

test.each(['old stays', 'old departs', 'old update rejects'] as const)('delayed screen outcome (%s) cannot cancel its renewed owner', async mode => {
  const f = await liveFixture();
  const screen = target(f.hostGrant.screen);
  const first = providerJoin(screen);
  const held = holdPermission(screen);
  const revoked = vi.fn();
  f.host.on('media:revoked', revoked);
  let replacement;
  try {
    await held.waiting;
    await rotateAv(f, 'preview');
    const renewed = await f.grant(f.host);
    providerJoin(target(renewed));
    replacement = mode === 'old stays' ? first : providerJoin(screen);
  } finally { await held.finish(mode !== 'old update rejects'); }
  await runJob('media');
  expect(present(screen)).toBe(replacement);
  expect(revoked).not.toHaveBeenCalled();
  expect(provider.deleteRoom).not.toHaveBeenCalledWith(screen.room);
});

test('a renewed seat that loses membership while its prior screen update is held is revoked', async () => {
  const f = await liveFixture();
  const memberGrant = await f.grant(f.seat);
  const screen = target(memberGrant.screen);
  providerJoin(screen);
  const held = holdPermission(screen);
  try {
    await held.waiting;
    await rotateAv(f, 'preview');
    const renewed = await f.grant(f.seat);
    const revoked = waitFor(f.seat, 'media:revoked');
    void revoked.catch(() => {});
    await api.patch(f.path + '/members/' + f.member.user.id).set(f.owner.auth).send({ action: 'kick' }).expect(200);
    expect(await revoked).toMatchObject({ grantId: renewed.grantId, pending: true });
    expect(rooms.has(screen.room)).toBe(false);
  } finally { await held.finish(true); }
  await runJob('media');
  expect(await f.join(f.seat)).toMatchObject({ code: 'NOT_IN_ROOM' });
});

test('private transition removes Watch access and lets seats renew without disturbing screen presence', async () => {
  const f = await liveFixture();
  const [av, screen] = await joined(f.hostGrant);
  const seat = await f.grant(f.seat);
  const seatScreen = target(seat.screen);
  await joined(seat);
  const before = present(screen), beforeSeat = present(seatScreen);
  const events = [
    waitFor(f.watch, 'room:watch-ended'), waitFor(f.watch, 'media:revoked'),
    waitFor(f.host, 'media:rejoin'), waitFor(f.seat, 'media:rejoin'),
  ];
  for (const event of events) void event.catch(() => {});
  const watcherRenewal = vi.fn();
  f.watch.on('media:rejoin', watcherRenewal);
  await db.query("UPDATE study_rooms SET visibility='private' WHERE id=$1", [f.roomId]);
  await runJob('watch');
  const [ended, revoked, hostRenewed, seatRenewed] = await Promise.all(events);
  expect(ended).toEqual({ roomId: f.roomId });
  expect(revoked).toMatchObject({ grantId: f.watchGrant.grantId, pending: true });
  expect(hostRenewed).toMatchObject({ grantId: f.hostGrant.grantId });
  expect(seatRenewed).toMatchObject({ grantId: seat.grantId });
  expect(watcherRenewal).not.toHaveBeenCalled();
  expect(rooms.has(av.room)).toBe(false);
  expect(present(screen)).toBe(before);
  expect(present(seatScreen)).toBe(beforeSeat);
  expect(await f.join(f.watch)).toMatchObject({ code: 'NOT_IN_ROOM' });
  expect((await db.query('SELECT 1 FROM session_participants WHERE session_id=$1 AND left_at IS NULL', [f.sessionId])).rowCount)
    .toBe(2);

  const next = await f.grant(f.host);
  const replaced = providerJoin(screen);
  providerJoin(target(next));
  await runJob('media');
  expect(present(screen)).toBe(replaced);
  expect(present(seatScreen)).toBe(beforeSeat);
});

test('explicit room close starts both deletions while permission update is pending and never renews callers', async () => {
  const f = await liveFixture();
  const [av, screen] = await joined(f.hostGrant);
  const seat = await f.grant(f.seat);
  const seatScreen = target(seat.screen);
  providerJoin(seatScreen);
  const held = holdPermission(seatScreen);
  const listeners = [f.host, f.seat, f.watch].map(tab => {
    const renewal = vi.fn();
    tab.on('media:rejoin', renewal);
    const closed = waitFor(tab, 'room:closed');
    const revoked = waitFor(tab, 'media:revoked');
    void closed.catch(() => {});
    void revoked.catch(() => {});
    return { renewal, closed, revoked };
  });
  const created = provider.createRoom.mock.calls.length;
  try {
    await held.waiting;
    await api.post(f.path + '/close').set(f.owner.auth).expect(200);
    expect(provider.deleteRoom).toHaveBeenCalledWith(av.room);
    expect(provider.deleteRoom).toHaveBeenCalledWith(screen.room);
    for (const listener of listeners) {
      expect(await listener.closed).toMatchObject({ roomId: f.roomId });
      expect(await listener.revoked).toMatchObject({ roomId: f.roomId, pending: true });
    }
  } finally { await held.finish(true); }
  await runJob('media');
  expect(rooms.has(av.room)).toBe(false);
  expect(rooms.has(screen.room)).toBe(false);
  for (const listener of listeners) expect(listener.renewal).not.toHaveBeenCalled();
  expect(await f.join(f.host)).toMatchObject({ code: 'NOT_IN_ROOM' });
  expect(provider.createRoom).toHaveBeenCalledTimes(created);
});

test.each(['preview', 'moderation'] as const)('%s finishes a committed room retirement when its watcher disconnects before commit', async reason => {
  const f = await fixture(reason === 'moderation');
  const host = await f.grant(f.host);
  const watcher = await f.grant(f.watch);
  const av = target(host).room;
  const marked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const forgotten = Promise.withResolvers<void>();
  const original = pg.Client.prototype.query;
  let holding = false;
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    const result = Reflect.apply(original, this, args);
    if (typeof args[0] !== 'string') return result;
    if (!holding && args[0].includes('UPDATE media_provider_rooms SET retiring=true')) {
      holding = true;
      return Promise.resolve(result).then(async value => {
        marked.resolve();
        await release.promise;
        return value;
      });
    }
    const ids = (args[1] as unknown[][] | undefined)?.[0];
    if (args[0].startsWith('DELETE FROM media_provider_participants') && Array.isArray(ids) &&
        ids.includes(target(watcher).identity))
      void Promise.resolve(result).then(() => queueMicrotask(() => forgotten.resolve()));
    return result;
  } as typeof original);
  const action = reason === 'preview'
    ? send(f.host, 'room:preview:set', { roomId: f.roomId, ...request(), enabled: false })
    : api.patch(f.path + '/members/' + f.viewer.user.id).set(f.owner.auth).send({ action: 'ban' }).expect(200).then(response => response.body);
  try {
    await Promise.race([marked.promise, action.then(() => { throw Error('Retirement mark was not reached'); })]);
    f.watch.disconnect();
    await Promise.race([forgotten.promise, action.then(() => { throw Error('Watcher cleanup did not finish'); })]);
  } finally {
    release.resolve();
    try { await action; } finally { spy.mockRestore(); }
  }
  await runJob('media');
  expect(rooms.has(av)).toBe(false);
  expect((await db.query('SELECT 1 FROM media_provider_rooms WHERE room_id=$1 AND retiring', [f.roomId])).rowCount).toBe(0);
  expect(await f.join(f.host)).toMatchObject({ ok: true });
});
