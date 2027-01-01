import { expect, test, vi } from 'vitest';
import type { MediaJoin } from '@nexus/contracts';
import { instance, provider, providerJoin, request, rooms, send, target, tick } from '../../helpers/media/source-fixture.ts';
import { createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';

type Tab = Awaited<ReturnType<typeof connect>>;
type Renewal = { roomId: string; grantId: string; mediaEpoch: number; nextMediaEpoch: number };

const join = (tab: Tab, roomId: string) => send(tab, 'media:join', { roomId, ...request() });

function credential(ack: Awaited<ReturnType<typeof join>>): MediaJoin {
  expect(ack, JSON.stringify(ack)).toMatchObject({ ok: true });
  return ack.data;
}

async function lanes(roomId: string) {
  const { rows } = await db.query('SELECT kind, name, retiring FROM media_provider_rooms WHERE room_id=$1 ORDER BY kind', [roomId]);
  return rows;
}

function holdCredentials(kind: 'main' | 'screen', count: number) {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const issue = provider.issueJoinCredential.getMockImplementation()!;
  provider.issueJoinCredential.mockImplementation(async endpoint => {
    if (endpoint.kind === kind && count > 0) {
      if (--count === 0) entered.resolve();
      await release.promise;
    }
    return issue(endpoint);
  });
  return {
    entered: entered.promise,
    release() {
      provider.issueJoinCredential.mockImplementation(issue);
      release.resolve();
    },
  };
}

async function callingRoom() {
  const { host, guest, ids } = await setup();
  const viewer = await register();
  const watch = await connect(viewer.token);
  const { roomId } = ids;
  expect(await send(watch, 'room:join', { roomId, lurk: true })).toMatchObject({ ok: true });
  const calls = [];
  for (const tab of [host, guest, watch]) {
    const call = credential(await join(tab, roomId));
    providerJoin(call);
    if (call.screen) providerJoin(call.screen);
    calls.push(call);
  }
  await tick();
  return { host, guest, watch, ids, calls };
}

async function lockWatch({ host, guest, watch, ids: { roomId }, calls }: Awaited<ReturnType<typeof callingRoom>>) {
  const renewals = [host, guest].map(tab => waitFor<Renewal>(tab, 'media:rejoin'));
  const ended = waitFor(watch, 'room:watch-ended');
  for (const event of [...renewals, ended]) void event.catch(() => {});
  expect(await send(host, 'room:preview:set', { roomId, ...request(), enabled: false }))
    .toMatchObject({ ok: true, data: { pending: false } });
  expect(await ended).toEqual({ roomId });
  const events = await Promise.all(renewals);
  for (const [i, event] of events.entries()) {
    expect(event).toEqual({ roomId, grantId: calls[i].grantId, mediaEpoch: calls[i].mediaEpoch,
      nextMediaEpoch: calls[i].mediaEpoch + 1 });
  }
  expect(rooms.has(target(calls[0]).room)).toBe(false);
  return events[0].nextMediaEpoch;
}

test.each(['before allocation', 'during credential issuance', 'after credential acknowledgement'] as const)(
  'two Watch-lock renewals share one main lane when their carried screen disconnects %s', async timing => {
    const f = await callingRoom();
    const { host, guest, ids: { roomId, sessionId }, calls } = f;
    const counts = vi.fn();
    host.on('media:call-count', counts);
    const epoch = await lockWatch(f);
    const screen = target(calls[0].screen!).room;
    const detachScreens = async () => {
      for (const call of calls.slice(0, 2)) rooms.get(screen)?.delete(target(call.screen!).identity);
      await tick();
    };
    if (timing === 'before allocation') await detachScreens();
    const held = timing === 'during credential issuance' ? holdCredentials('main', 2) : undefined;
    const joining = Promise.all([join(host, roomId), join(guest, roomId)]);
    let acks;
    try {
      if (held) {
        await Promise.race([held.entered, joining.then(() => { throw Error('Both credential requests must reach the provider'); })]);
        await detachScreens();
      }
    } finally {
      held?.release();
      acks = await joining;
    }
    const renewed = acks.map(credential);
    if (timing === 'after credential acknowledgement') await detachScreens();
    const main = target(renewed[0]).room;
    expect(main).not.toBe(target(calls[0]).room);
    expect(renewed.map(call => call.mediaEpoch)).toEqual([epoch, epoch]);
    expect(renewed.map(call => target(call).room)).toEqual([main, main]);
    expect(renewed.map(call => target(call.screen!))).toEqual(calls.slice(0, 2).map(call => target(call.screen!)));
    expect(provider.deleteRoom).not.toHaveBeenCalledWith(screen);
    expect(await lanes(roomId)).toEqual([
      { kind: 'main', name: main, retiring: false }, { kind: 'screen', name: screen, retiring: false },
    ]);
    const first = renewed[0], second = renewed[1];
    const confirmed = async (count: number) => {
      await tick();
      await vi.waitFor(() => expect(counts).toHaveBeenLastCalledWith({
        roomId, sessionId, mediaEpoch: epoch, count, revision: expect.any(Number),
      }));
    };
    await confirmed(0);
    for (const call of renewed) providerJoin(call.screen!);
    await confirmed(0);
    providerJoin(first);
    await confirmed(1);
    providerJoin(second);
    await confirmed(2);
    expect(provider.setPermissions).toHaveBeenCalledWith(target(first), { canSubscribe: true, sources: [] });
    expect(provider.setPermissions).toHaveBeenCalledWith(target(second), { canSubscribe: true, sources: [] });
    expect(await join(f.watch, roomId)).toMatchObject({ ok: false, code: 'NOT_IN_ROOM' });
  },
);

test('a provider list failure from the retired main cannot rotate its replacement', async () => {
  const f = await callingRoom();
  const { host, guest, ids: { roomId }, calls } = f;
  const oldMain = target(calls[0]).room;
  const list = provider.listParticipants.getMockImplementation()!;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  provider.listParticipants.mockImplementation(async room => {
    if (room === oldMain) {
      entered.resolve();
      await release.promise;
      throw Error('List completed after the old room was deleted');
    }
    return list(room);
  });
  const reconciling = tick();
  let renewed: MediaJoin[];
  try {
    await Promise.race([entered.promise, reconciling.then(() => { throw Error('Old list was never started'); })]);
    await lockWatch(f);
    renewed = (await Promise.all([join(host, roomId), join(guest, roomId)])).map(credential);
    for (const call of renewed) providerJoin(call);
  } finally {
    provider.listParticipants.mockImplementation(list);
    release.resolve();
    await reconciling;
  }
  await tick();
  expect(provider.deleteRoom).not.toHaveBeenCalledWith(target(renewed[0]).room);
  for (const call of renewed) expect(instance(call)).toBeDefined();
});

test('first simultaneous callers share one board and credentials never hold up another room', async () => {
  const { host, guest, ids: { roomId } } = await setup();
  const otherOwner = await register();
  const other = await createRoom(otherOwner);
  const otherTab = await connect(otherOwner.token);
  expect(await send(otherTab, 'room:join', { roomId: other.id })).toMatchObject({ ok: true });
  const held = holdCredentials('main', 1);
  const joins = [join(host, roomId), join(guest, roomId)];
  // Either socket can reach the credential hold first.
  const unblocked = Promise.race(joins);
  try {
    await Promise.race([held.entered, unblocked.then(() => { throw Error('Neither caller reached the credential hold'); })]);
    const [unblockedAck, otherAck] = await Promise.all([unblocked, join(otherTab, other.id)]);
    expect(target(credential(otherAck)).room).not.toBe(target(credential(unblockedAck)).room);
  } finally {
    held.release();
    await Promise.allSettled(joins);
  }
  const [first, second] = (await Promise.all(joins)).map(credential);
  expect(first.mediaEpoch).toBe(second.mediaEpoch);
  expect(target(first).room).toBe(target(second).room);
  expect(target(first.screen!).room).toBe(target(second.screen!).room);
  expect(await lanes(roomId)).toEqual([
    { kind: 'main', name: target(first).room, retiring: false },
    { kind: 'screen', name: target(first.screen!).room, retiring: false },
  ]);
});

test('disconnecting during renewal revokes immediately and stale issuance cannot affect a subsequent call', async () => {
  const f = await callingRoom();
  const { host, guest, ids: { roomId }, calls } = f;
  await lockWatch(f);
  const held = holdCredentials('main', 1);
  const joining = join(host, roomId).catch(() => undefined);
  const screen = target(calls[0].screen!).room;
  const guestRenewal = waitFor<Renewal>(guest, 'media:rejoin');
  void guestRenewal.catch(() => {});
  let next: MediaJoin;
  try {
    await Promise.race([held.entered, joining.then(() => { throw Error('Renewal did not reach provider'); })]);
    host.disconnect();
    await guestRenewal;
    expect(rooms.has(screen)).toBe(false);
    expect(provider.deleteRoom).toHaveBeenCalledWith(screen);
    next = credential(await join(guest, roomId));
    providerJoin(next);
  } finally {
    held.release();
    await joining;
  }
  await tick();
  expect(instance(next)).toBeDefined();
  expect(provider.deleteRoom).not.toHaveBeenCalledWith(target(next).room);
});
