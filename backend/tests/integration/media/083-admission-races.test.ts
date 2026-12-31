import pg from 'pg';
import { Socket } from 'socket.io';
import { expect, test, vi } from 'vitest';
import { createRoom, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

type Client = Awaited<ReturnType<typeof connect>>;
const send = (tab: Client, event: string, input: object) => tab.timeout(5000).emitWithAck(event, input);

async function fixture() {
  const owner = await register(), viewer = await register();
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const ids = { roomId, sessionId };
  const host = await connect(owner.token);
  const tab = await connect(viewer.token);
  expect(await send(host, 'room:join', ids)).toMatchObject({ ok: true });
  expect(await send(host, 'room:phase:set', { roomId, phase: 'DISCUSSION' })).toMatchObject({ ok: true });
  const switchPreview = async (enabled: boolean) => {
    expect(await send(host, 'room:preview:set', { roomId, enabled, requestId: crypto.randomUUID() }))
      .toMatchObject({ ok: true });
  };
  const chat = async (body: string) => {
    expect(await send(host, 'chat:send', { ...ids, body })).toMatchObject({ ok: true });
  };
  return { viewer, ids, tab, switchPreview, chat };
}

test('an unapproved Watch gets no broadcasts during delayed authorization or after rejection', async () => {
  const { ids, tab, switchPreview, chat } = await fixture();
  const entered = gate(), release = gate();
  const original = pg.Client.prototype.query;
  let paused = false;
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    if (!paused && String(args[0]).includes('SELECT * FROM study_rooms WHERE id = $1 LIMIT 1')
        && (args[1] as unknown[])?.[0] === ids.roomId) {
      paused = true;
      entered.resolve();
      return release.promise.then(() => Reflect.apply(original, this, args));
    }
    return Reflect.apply(original, this, args);
  });
  const packets = vi.fn();
  tab.onAny(packets);
  const joining = send(tab, 'room:join', { ...ids, lurk: true });
  try {
    await Promise.race([entered.promise, joining.then(() => { throw Error('Join skipped authorization'); })]);
    await chat('before authorization');
    await switchPreview(false);
    release.resolve();
    expect(await joining).toMatchObject({ ok: false });
    await switchPreview(true);
    await chat('after rejection');
    expect(await send(tab, 'room:leave', ids)).toMatchObject({ code: 'NOT_IN_ROOM' });
    expect(packets).not.toHaveBeenCalled();
    expect(await send(tab, 'room:join', { ...ids, lurk: true })).toMatchObject({ ok: true });
    const delivered = waitFor(tab, 'chat:new');
    await chat('after a fresh admission');
    expect(await delivered).toMatchObject({ body: 'after a fresh admission' });
  } finally {
    release.resolve();
    spy.mockRestore();
    await joining.catch(() => {});
  }
});

test('a detached repeat cannot reattach or disturb a newer account visit', async () => {
  const { viewer, ids, tab, switchPreview, chat } = await fixture();
  const other = await createRoom(await register());
  expect(await send(tab, 'room:join', { ...ids, lurk: true })).toMatchObject({ ok: true });
  const entered = gate(), release = gate();
  const targetClients = new WeakSet<pg.Client>();
  const original = pg.Client.prototype.query;
  let paused = false;
  const spy = vi.spyOn(pg.Client.prototype, 'query').mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    const sql = String(args[0]);
    const values = args[1] as unknown[];
    if (sql.includes('SELECT member_status, role FROM room_members')
        && values?.[0] === ids.roomId && values[1] === viewer.user.id) targetClients.add(this);
    const result = Reflect.apply(original, this, args);
    if (!paused && sql === 'COMMIT' && targetClients.has(this)) {
      paused = true;
      return Promise.resolve(result).then(async value => {
        entered.resolve();
        await release.promise;
        return value;
      });
    }
    return result;
  });
  const packets = vi.fn();
  tab.onAny(packets);
  const joining = send(tab, 'room:join', { ...ids, lurk: true });
  try {
    await Promise.race([entered.promise, joining.then(() => { throw Error('Repeat skipped the entry barrier'); })]);
    const ended = waitFor(tab, 'room:watch-ended');
    await switchPreview(false);
    await ended;
    packets.mockClear();
    const newer = await connect(viewer.token);
    expect(await send(newer, 'room:join', { roomId: other.id, lurk: true })).toMatchObject({ ok: true });
    await switchPreview(true);
    release.resolve();
    const rejected = await joining;
    await chat('after the old visit ended');
    const left = await send(tab, 'room:leave', ids);
    expect(packets).not.toHaveBeenCalled();
    expect(rejected).toMatchObject({ code: 'NOT_IN_ROOM' });
    expect(left).toMatchObject({ code: 'NOT_IN_ROOM' });
    expect(await send(tab, 'room:join', { ...ids, lurk: true })).toMatchObject({ code: 'INVALID_STATE' });
    expect(await send(newer, 'room:leave', { roomId: other.id })).toEqual({ ok: true, data: { state: 'released' } });
    expect(await send(tab, 'room:join', { ...ids, lurk: true })).toMatchObject({ ok: true });
  } finally {
    release.resolve();
    spy.mockRestore();
    await joining.catch(() => {});
  }
});


test('a late adapter attachment after Watch revocation delivers no room traffic', async () => {
  const { ids, tab, switchPreview, chat } = await fixture();
  const entered = gate(), release = gate();
  const original = Socket.prototype.join;
  const spy = vi.spyOn(Socket.prototype, 'join').mockImplementation(async function (this: Socket, rooms) {
    if (this.id !== tab.id || rooms !== ids.roomId) return original.call(this, rooms);
    entered.resolve();
    await release.promise;
    await original.call(this, rooms);
    await chat('while the revoked attachment completes');
  });
  const packets = vi.fn();
  tab.onAny(packets);
  const joining = send(tab, 'room:join', { ...ids, lurk: true });
  try {
    await Promise.race([entered.promise, joining.then(() => { throw Error('Join skipped the adapter barrier'); })]);
    await switchPreview(false);
    release.resolve();
    expect(await joining).toMatchObject({ ok: false });
    expect(await send(tab, 'room:leave', ids)).toMatchObject({ code: 'NOT_IN_ROOM' });
    expect(packets).not.toHaveBeenCalled();
  } finally {
    release.resolve();
    spy.mockRestore();
    await joining.catch(() => {});
  }
});
