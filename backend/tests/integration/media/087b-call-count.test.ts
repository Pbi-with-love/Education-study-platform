import { expect, test, vi } from 'vitest';
import { instance, provider, providerJoin, publish, request, rooms, send, target, tick } from '../../helpers/media/source-fixture.ts';
import { api, createRoom, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';
import { deliver } from '../../helpers/media/webhook.ts';

vi.hoisted(() => Object.assign(process.env, {
  LIVEKIT_URL: 'ws://127.0.0.1:7880', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret', LIVEKIT_ROOM_AUTO_CREATE: 'false',
}));

type Tab = Awaited<ReturnType<typeof connect>>;
type Call = { token: string; screen?: { token: string }; grantId: string; mediaEpoch: number };
type Count = { roomId: string; sessionId: string; mediaEpoch: number | null; revision: number; count: number };

function observe(tab: Tab) {
  const values: Count[] = [];
  tab.on('media:call-count', value => values.push(value));
  return values;
}

async function fixture() {
  const [owner, member, viewer] = await Promise.all([register(), register(), register()]);
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const ids = { roomId, sessionId };
  const path = '/api/rooms/' + roomId;
  await api.post(path + '/join').set(member.auth).expect(200);
  const [host, seat, watch] = await Promise.all([owner, member, viewer].map(user => connect(user.token)));
  const [counts, seatCounts, watchCounts] = [host, seat, watch].map(observe);
  const hostWatchers = vi.fn(), memberWatchers = vi.fn(), viewerWatchers = vi.fn(), viewers = vi.fn();
  host.on('room:watchers', hostWatchers);
  host.on('room:viewers', viewers);
  seat.on('room:watchers', memberWatchers);
  watch.on('room:watchers', viewerWatchers);
  const enter = async (tab: Tab, lurk = false) => {
    expect(await send(tab, 'room:join', { roomId, lurk })).toMatchObject({ ok: true });
  };
  await enter(host);
  await enter(seat);
  await enter(watch, true);
  expect(await send(host, 'room:phase:set', { roomId, phase: 'DISCUSSION' })).toEqual({ ok: true });
  const join = async (tab: Tab): Promise<Call> => {
    const ack = await send(tab, 'media:join', { roomId, ...request() });
    expect(ack, JSON.stringify(ack)).toMatchObject({ ok: true });
    return ack.data;
  };
  const leave = (tab: Tab, { grantId, mediaEpoch }: Call) => send(tab, 'media:leave', { roomId, grantId, mediaEpoch, ...request() });
  const source = (tab: Tab, { grantId, mediaEpoch }: Call, enabled: boolean) =>
    send(tab, 'media:source', { roomId, grantId, mediaEpoch, ...request(), source: 'camera', enabled });
  const count = (values: Count[], total: number, mediaEpoch: number | null) => {
    const latest = values.at(-1);
    expect(latest).toEqual({ ...ids, mediaEpoch, count: total, revision: expect.any(Number) });
    expect(Number.isInteger(latest!.revision)).toBe(true);
    return latest!;
  };
  return { ids, path, owner, member, viewer, host, seat, watch, counts, seatCounts, watchCounts, enter, join, leave, source,
    count, viewers, hostWatchers, memberWatchers, viewerWatchers };
}

function notice(call: Call, event: 'participant_joined' | 'participant_left', sid: string) {
  const { room, identity } = target(call);
  return deliver({ id: crypto.randomUUID(), event, room: { name: room }, participant: { identity, sid } });
}

test('replays zero and counts silent main attachments once, keeping Watch and other rooms separate', async () => {
  const f = await fixture();
  const otherOwner = await register();
  const other = await createRoom(otherOwner);
  const otherTab = await connect(otherOwner.token);
  const otherCounts = observe(otherTab);
  const unready = observe(await connect(f.owner.token));
  expect(await send(otherTab, 'room:join', { roomId: other.id })).toMatchObject({ ok: true });
  const empty = f.count(f.counts, 0, null);
  expect(f.seatCounts).toEqual([empty]);
  expect(f.watchCounts).toEqual([empty]);
  const host = await f.join(f.host);
  const credentialOnly = f.count(f.counts, 0, host.mediaEpoch);
  expect(credentialOnly.revision).toBeGreaterThan(empty.revision);
  const watch = await f.join(f.watch);
  expect(f.watchCounts.at(-1)).toEqual(credentialOnly);
  providerJoin(watch);
  providerJoin(host.screen!);
  await tick();
  expect(f.counts.at(-1)).toEqual(credentialOnly);

  providerJoin(host);
  await tick();
  await vi.waitFor(() => f.count(f.counts, 1, host.mediaEpoch));
  const caller = f.count(f.counts, 1, host.mediaEpoch);
  expect(caller.revision).toBeGreaterThan(credentialOnly.revision);
  expect(f.seatCounts.at(-1)).toEqual(caller);
  expect(f.watchCounts.at(-1)).toEqual(caller);
  const seat = await f.join(f.seat);
  expect(f.seatCounts.at(-1)).toEqual(caller);
  providerJoin(seat);
  await tick();
  await vi.waitFor(() => f.count(f.counts, 2, host.mediaEpoch));
  const pair = f.count(f.counts, 2, host.mediaEpoch);
  expect(pair.revision).toBeGreaterThan(caller.revision);

  const sibling = await connect(f.owner.token);
  const replay = observe(sibling);
  await f.enter(sibling);
  expect(replay).toEqual([pair]);
  expect(await send(sibling, 'media:join', { roomId: f.ids.roomId, ...request() })).toMatchObject({ code: 'MEDIA_IN_USE' });

  const previous = f.counts.length;
  expect(await f.source(f.host, host, true)).toMatchObject({ ok: true });
  await publish(host, 'camera');
  expect(await f.source(f.host, host, false)).toMatchObject({ ok: true });
  await tick();
  expect(f.counts).toHaveLength(previous);
  expect(f.counts.at(-1)).toEqual(pair);
  await send(otherTab, 'room:join', { roomId: other.id });
  expect(otherCounts).toHaveLength(2);
  expect(otherCounts.every(value => value.roomId === other.id && value.count === 0)).toBe(true);
  expect(unready).toEqual([]);
  expect(f.viewers.mock.calls).toEqual([[{ roomId: f.ids.roomId, count: 1 }]]);
  expect(f.hostWatchers).toHaveBeenLastCalledWith({
    roomId: f.ids.roomId, revision: expect.any(Number),
    watchers: [{ userId: f.viewer.user.id, displayName: f.viewer.credentials.displayName }],
  });
  expect(f.memberWatchers).not.toHaveBeenCalled();
  expect(f.viewerWatchers).not.toHaveBeenCalled();

  providerJoin(host);
  await tick();
  await vi.waitFor(() => f.count(f.counts, 0, f.counts.at(-1)?.mediaEpoch ?? null));
  expect(f.counts.slice(previous).map(value => value.count)).not.toContain(1);
});

test('drops on pending withdrawal and ignores late confirmations while the old room remains present', async () => {
  const f = await fixture();
  const call = await f.join(f.host);
  providerJoin(call);
  await tick();
  await vi.waitFor(() => f.count(f.counts, 1, call.mediaEpoch));
  const active = f.count(f.counts, 1, call.mediaEpoch);
  const sid = instance(call)!.sid;
  const remove = provider.deleteRoom.getMockImplementation()!;
  provider.deleteRoom.mockImplementation(async () => {});
  try {
    expect(await f.leave(f.host, call)).toMatchObject({ ok: true, data: { status: 'pending' } });
    const withdrawn = f.count(f.counts, 0, call.mediaEpoch);
    expect(withdrawn.revision).toBeGreaterThan(active.revision);
    expect(instance(call)!.sid).toBe(sid);
    expect((await notice(call, 'participant_joined', sid)).status).toBe(200);
    await tick();
    expect(f.counts.at(-1)).toEqual(withdrawn);
    expect(await send(f.host, 'chat:send', { ...f.ids, body: 'Still studying' })).toMatchObject({ ok: true });
  } finally { provider.deleteRoom.mockImplementation(remove); }
});

test.each(['notification', 'reconciliation', 'detach', 'moderation'] as const)('drops a confirmed caller on %s', async mode => {
  const f = await fixture();
  const call = await f.join(f.seat);
  providerJoin(call);
  await tick();
  await vi.waitFor(() => f.count(f.counts, 1, call.mediaEpoch));
  const active = f.count(f.counts, 1, call.mediaEpoch);
  if (mode === 'detach') {
    f.seat.disconnect();
  } else if (mode === 'moderation') {
    const before = f.seatCounts.length;
    await api.patch(f.path + '/members/' + f.member.user.id).set(f.owner.auth).send({ action: 'kick' }).expect(200);
    expect(f.seatCounts).toHaveLength(before);
  } else {
    const sid = instance(call)!.sid;
    const endpoint = target(call);
    rooms.get(endpoint.room)!.delete(endpoint.identity);
    if (mode === 'notification') expect((await notice(call, 'participant_left', sid)).status).toBe(200);
    else await tick();
  }
  await vi.waitFor(() => f.count(f.counts, 0, f.counts.at(-1)?.mediaEpoch ?? null));
  expect(f.counts.at(-1)!.revision).toBeGreaterThan(active.revision);
});

test('rotation resets the count and an existing main SID needs a fresh observation after renewal', async () => {
  const f = await fixture();
  const call = await f.join(f.host);
  providerJoin(call);
  providerJoin(call.screen!);
  await tick();
  await vi.waitFor(() => f.count(f.counts, 1, call.mediaEpoch));
  const before = f.count(f.counts, 1, call.mediaEpoch);
  const renewal = waitFor<{ nextMediaEpoch: number }>(f.host, 'media:rejoin');
  const list = provider.listParticipants.getMockImplementation()!;
  provider.listParticipants.mockImplementation(async room => {
    if (room === target(call.screen!).room) throw Error('Simulated screen lane failure');
    return list(room);
  });
  let epoch: number;
  try {
    await tick();
    epoch = (await renewal).nextMediaEpoch;
  } finally { provider.listParticipants.mockImplementation(list); }
  expect(epoch).toBeGreaterThan(call.mediaEpoch);
  const reset = f.count(f.counts, 0, epoch);
  expect(reset.revision).toBeGreaterThan(before.revision);
  const sid = instance(call)!.sid;
  await tick();
  expect(f.counts.at(-1)).toEqual(reset);
  const next = await f.join(f.host);
  expect(next.mediaEpoch).toBe(epoch);
  expect(target(next)).toEqual(target(call));
  expect(instance(next)!.sid).toBe(sid);
  expect(f.counts.at(-1)).toEqual(reset);
  await tick();
  await vi.waitFor(() => f.count(f.counts, 1, epoch));
  const active = f.count(f.counts, 1, epoch);
  expect(active.revision).toBeGreaterThan(reset.revision);
  expect((await notice(call, 'participant_left', crypto.randomUUID())).status).toBe(200);
  await tick();
  expect(f.counts.at(-1)).toEqual(active);

  const returning = await connect(f.owner.token);
  const replay = observe(returning);
  await f.enter(returning);
  expect(replay).toEqual([active]);
  await api.post(f.path + '/close').set(f.owner.auth).expect(200);
  await vi.waitFor(() => f.count(replay, 0, epoch));
  expect(replay.at(-1)!.revision).toBeGreaterThan(active.revision);
  expect((await notice(call, 'participant_joined', sid)).status).toBe(200);
  await tick();
  expect(replay).toHaveLength(2);
});

test('a later session in the same room receives its own empty replay and ignores the retired lane', async () => {
  const f = await fixture();
  const call = await f.join(f.host);
  providerJoin(call);
  await tick();
  await vi.waitFor(() => f.count(f.counts, 1, call.mediaEpoch));
  const sid = instance(call)!.sid;
  expect(await send(f.seat, 'room:leave', f.ids)).toEqual({ ok: true, data: { state: 'released' } });
  const ended = waitFor(f.watch, 'session:ended');
  expect(await send(f.host, 'room:leave', f.ids)).toEqual({ ok: true, data: { state: 'released' } });
  expect(await ended).toEqual(f.ids);
  await tick();

  const joined = await api.post(f.path + '/join').set(f.owner.auth).expect(200);
  const sessionId = joined.body.sessionId;
  expect(sessionId).toEqual(expect.any(String));
  expect(sessionId).not.toBe(f.ids.sessionId);
  const returning = await connect(f.owner.token);
  const replays = observe(returning);
  await f.enter(returning);
  const empty = { roomId: f.ids.roomId, sessionId, mediaEpoch: null, count: 0, revision: expect.any(Number) };
  expect(replays).toEqual([empty]);
  expect((await notice(call, 'participant_joined', sid)).status).toBe(200);
  await tick();
  await f.enter(returning);
  expect(replays).toEqual([empty, empty]);
});
