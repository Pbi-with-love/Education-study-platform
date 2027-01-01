import pg from 'pg';
import { Socket } from 'socket.io';
import { expect, test, vi } from 'vitest';
import { logs } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

type Client = Awaited<ReturnType<typeof connect>>;
type Account = Awaited<ReturnType<typeof register>>;
const ask = (tab: Client, event: string, input: object) => tab.timeout(5000).emitWithAck(event, input);

function gate() {
  let open!: () => void;
  const promise = new Promise<void>(resolve => { open = resolve; });
  return { promise, open };
}

async function fixture() {
  const owner = await register();
  const room = await createRoom(owner);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const host = await connect(owner.token);
  expect(await ask(host, 'room:join', ids)).toMatchObject({ ok: true });
  const counts: number[] = [];
  const lists: string[][] = [];
  host.on('room:viewers', ({ count }) => counts.push(count));
  host.on('room:watchers', ({ watchers }) => lists.push(watchers.map((viewer: { userId: string }) => viewer.userId)));
  const watch = async (viewer: Account) => {
    const tab = await connect(viewer.token);
    expect(await ask(tab, 'room:join', { ...ids, lurk: true })).toMatchObject({ ok: true });
    return tab;
  };
  const addMember = async (member: Account) => {
    const path = '/api/rooms/' + ids.roomId;
    const requestId = crypto.randomUUID();
    await api.post(path + '/join').set(member.auth).send({ requestId }).expect(200);
    await api.delete('/api/library/entries/' + requestId).set(member.auth)
      .expect(200, { ok: true, entry: { requestId, state: 'released' } });
  };
  const setPreview = async (enabled: boolean) => {
    expect(await ask(host, 'room:preview:set', { roomId: ids.roomId, requestId: crypto.randomUUID(), enabled }))
      .toMatchObject({ ok: true });
  };
  return { owner, ids, host, counts, lists, watch, addMember, setPreview };
}

async function departed(roomId: string, offset: number) {
  await vi.waitFor(() => expect(logs().slice(offset).some(line =>
    line.event === 'disconnect' && line.roomId === roomId)).toBe(true));
}

function observeJoined(tab: Client, onJoined: (socket: Socket) => void) {
  const emit = Socket.prototype.emit;
  return vi.spyOn(Socket.prototype, 'emit').mockImplementation(function (this: Socket, ...args: unknown[]) {
    if (this.id === tab.id && args[0] === 'room:joined') onJoined(this);
    return Reflect.apply(emit, this, args);
  });
}

async function dropOnJoined(tab: Client, ids: { roomId: string; sessionId: string }, lurk: boolean,
  whileHeld?: (socket: Socket) => Promise<void>) {
  const release = gate(), disconnected = gate();
  let server: Socket | undefined;
  let committed = false;
  const emitSpy = observeJoined(tab, socket => {
    server = socket;
    socket.once('disconnect', disconnected.open);
  });
  const query = pg.Client.prototype.query;
  let held = false;
  const querySpy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    const result = Reflect.apply(query, this, args);
    if (!server || held || args[0] !== 'COMMIT') return result;
    held = true;
    return Promise.resolve(result).then(async value => {
      committed = true;
      await release.promise;
      return value;
    });
  });
  const offset = logs().length;
  tab.once('room:joined', () => tab.disconnect());
  try {
    tab.emit('room:join', { ...ids, lurk });
    await vi.waitFor(() => expect(committed).toBe(true));
    await disconnected.promise;
    if (whileHeld) await whileHeld(server!);
  } finally {
    release.open();
    querySpy.mockRestore();
    emitSpy.mockRestore();
  }
  await departed(ids.roomId, offset);
}

test('the last Watch dropping on room:joined before ack clears the public count and private list', async () => {
  const { ids, host, counts, lists } = await fixture();
  const viewer = await register();
  await dropOnJoined(await connect(viewer.token), ids, true);
  await vi.waitFor(() => {
    expect(counts).toEqual([1, 0]);
    expect(lists.at(-1)).toEqual([]);
  });
  expect(await ask(host, 'room:join', ids)).toMatchObject({ ok: true, data: { viewerCount: 0 } });
  const other = await createRoom(await register());
  expect(await ask(await connect(viewer.token), 'room:join', { roomId: other.id, lurk: true })).toMatchObject({ ok: true });
});

test.each([true, false])('a ready drop counts distinct accounts once (same account: %s)', async sameAccount => {
  const { ids, counts, lists, watch } = await fixture();
  const remaining = await register();
  const sibling = await watch(remaining);
  const leaving = sameAccount ? remaining : await register();
  await dropOnJoined(await connect(leaving.token), ids, true);
  await vi.waitFor(() => {
    expect(counts).toEqual(sameAccount ? [1] : [1, 2, 1]);
    expect(lists.at(-1)).toEqual([remaining.user.id]);
  });
  expect(await ask(sibling, 'room:leave', ids)).toEqual({ ok: true, data: { state: 'released' } });
  await vi.waitFor(() => expect(counts.at(-1)).toBe(0));
});

test('a queued leave counts its ready tab even if the adapter has already removed it', async () => {
  const { ids, counts, lists } = await fixture();
  const tab = await connect((await register()).token);
  const spy = observeJoined(tab, socket => socket.once('room:leave', () => socket.disconnect(true)));
  try {
    expect(await ask(tab, 'room:join', { ...ids, lurk: true })).toMatchObject({ ok: true });
    const offset = logs().length;
    tab.emit('room:leave', ids);
    await departed(ids.roomId, offset);
    await vi.waitFor(() => {
      expect(counts).toEqual([1, 0]);
      expect(lists.at(-1)).toEqual([]);
    });
  } finally { spy.mockRestore(); }
});

test.each(['lock', 'kick'])('a %s leaves a dropped ready Watch to its queued departure', async action => {
  const { owner, ids, counts, lists, addMember, setPreview } = await fixture();
  const viewer = await register();
  if (action === 'kick') await addMember(viewer);
  await dropOnJoined(await connect(viewer.token), ids, true, async server => {
    if (action === 'lock') {
      await setPreview(false);
      await setPreview(true);
    } else {
      await api.patch('/api/rooms/' + ids.roomId + '/members/' + viewer.user.id)
        .set(owner.auth).send({ action: 'kick' }).expect(200);
    }
    expect(server.data).toMatchObject({ roomId: ids.roomId, ready: true });
  });
  await vi.waitFor(() => {
    expect(counts).toEqual([1, 0]);
    expect(lists.at(-1)).toEqual([]);
  });
});

test('a pre-ready Watch disconnect adds no viewer and releases the visit after attachment completes', async () => {
  const { ids, host, counts, lists } = await fixture();
  const viewer = await register();
  const tab = await connect(viewer.token);
  const release = gate(), disconnected = gate();
  const join = Socket.prototype.join;
  let started = false;
  const spy = vi.spyOn(Socket.prototype, 'join').mockImplementation(async function (this: Socket, rooms) {
    if (this.id === tab.id && rooms === ids.roomId) {
      this.once('disconnect', disconnected.open);
      started = true;
      await release.promise;
    }
    await join.call(this, rooms);
  });
  const offset = logs().length;
  try {
    tab.emit('room:join', { ...ids, lurk: true });
    await vi.waitFor(() => expect(started).toBe(true));
    tab.disconnect();
    await disconnected.promise;
  } finally {
    release.open();
    spy.mockRestore();
  }
  await departed(ids.roomId, offset);
  expect(await ask(host, 'room:join', ids)).toMatchObject({ ok: true, data: { viewerCount: 0 } });
  expect(counts).toEqual([]);
  expect(lists.at(-1)).toEqual([]);
  const other = await createRoom(await register());
  expect(await ask(await connect(viewer.token), 'room:join', { roomId: other.id, lurk: true })).toMatchObject({ ok: true });
});

test('a ready seated drop sends its departure and leaves the Watch count and attendance grace intact', async () => {
  const { ids, host, counts, watch, addMember } = await fixture();
  const viewer = await register(), member = await register();
  await watch(viewer);
  await addMember(member);
  const tab = await connect(member.token);
  const socketId = tab.id;
  const left = waitFor(host, 'room:user-left');
  await dropOnJoined(tab, ids, false);
  expect(await left).toEqual({ roomId: ids.roomId, socketId });
  expect(counts).toEqual([1]);
  const { rows } = await db.query('SELECT left_at FROM session_participants WHERE session_id=$1 AND user_id=$2 ORDER BY joined_at',
    [ids.sessionId, member.user.id]);
  expect(rows.at(-1)).toEqual({ left_at: null });
});
