import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';

type Client = Awaited<ReturnType<typeof connect>>;
const ask = (socket: Client, event: string, data: object) => socket.timeout(6000).emitWithAck(event, data);

async function fixture() {
  const host = await register();
  const target = await register();
  const room = await createRoom(host);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const userId = target.user.id;
  const url = '/api/rooms/' + room.id;
  await api.post(url + '/join').set(target.auth).expect(200);
  const remove = (action: string, caller = host) =>
    api.patch(url + '/members/' + userId).set(caller.auth).send({ action });
  const closed = async () => {
    const { rows } = await db.query(
      'SELECT left_at >= joined_at AS closed FROM session_participants WHERE session_id=$1 AND user_id=$2',
      [ids.sessionId, userId],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.closed).toBe(true);
  };
  return { host, target, ids, userId, remove, closed, url };
}

test.each(['kick', 'ban'])('%s removes only the target in this room, including lurkers', async (action) => {
  const { host, target, ids, userId, remove, closed, url } = await fixture();
  const observer = await connect(host.token);
  const watcher = await register();
  const requestId = crypto.randomUUID();
  await api.post(url + '/join').set(watcher.auth).send({ requestId }).expect(200);
  await api.delete('/api/library/entries/' + requestId).set(watcher.auth).expect(200);
  const watch = await connect(watcher.token);
  const seated = await Promise.all([connect(target.token), connect(target.token)]);
  const tabs = [...seated, watch];
  for (const socket of [observer, ...tabs])
    expect(await ask(socket, 'room:join', { ...ids, lurk: socket === watch })).toMatchObject({ ok: true });
  const otherOwner = await register();
  const room = await createRoom(otherOwner);
  const other = await connect(otherOwner.token);
  const elsewhere = { roomId: room.id, sessionId: room.activeSessionId };
  expect(await ask(other, 'room:join', elsewhere)).toMatchObject({ ok: true });
  const leak = vi.fn();
  const left = vi.fn();
  const presence = vi.fn();
  observer.on('member:removed', leak).on('room:user-left', left).on('room:presence', presence);
  other.on('member:removed', leak);
  const removed = tabs.map((tab) => {
    const event = vi.fn();
    tab.on('member:removed', event).on('chat:new', leak);
    return event;
  });
  await remove(action, target).expect(403);
  expect(await ask(tabs[0], 'participant:status', { ...ids, status: 'reading' })).toMatchObject({ ok: true });
  for (const event of removed) expect(event).not.toHaveBeenCalled();

  await remove(action).expect(200);
  await closed();
  expect(await ask(watch, 'participant:status', { ...ids, status: 'reading' })).toMatchObject({ code: 'READ_ONLY' });
  expect(removed[2]).not.toHaveBeenCalled();
  for (const event of removed.slice(0, 2)) {
    expect(event).toHaveBeenCalledTimes(1);
    expect(event).toHaveBeenCalledWith({ roomId: ids.roomId, userId, reason: action === 'kick' ? 'kicked' : 'banned' });
  }
  await api.patch(url + '/members/' + watcher.user.id).set(host.auth).send({ action }).expect(200);
  await ask(observer, 'room:phase:set', { ...ids, phase: 'DISCUSSION' });
  const message = { ...ids, body: 'after removal' };
  expect(await ask(observer, 'chat:send', message)).toMatchObject({ ok: true });
  for (const [i, tab] of tabs.entries()) {
    expect(await ask(tab, 'chat:send', message)).toMatchObject({ code: 'NOT_IN_ROOM' });
    expect(tab.connected).toBe(true);
    expect(removed[i]).toHaveBeenCalledTimes(1);
    expect(removed[i]).toHaveBeenCalledWith({
      roomId: ids.roomId, userId: tab === watch ? watcher.user.id : userId,
      reason: action === 'kick' ? 'kicked' : 'banned',
    });
  }
  expect(await ask(other, 'room:leave', elsewhere)).toMatchObject({ ok: true });
  expect(leak).not.toHaveBeenCalled();
  for (const tab of tabs.slice(0, 2))
    expect(left).toHaveBeenCalledWith({ roomId: ids.roomId, socketId: tab.id });
  expect(presence.mock.lastCall?.[0].participants).toEqual([expect.objectContaining({ socketId: observer.id })]);
});

test('a queued ban wins over a socket joining first', async () => {
  const { target, ids, remove, closed, url } = await fixture();
  await api.post(url + '/leave').set(target.auth).send({ sessionId: ids.sessionId }).expect(200);
  const socket = await connect(target.token);
  const locker = await db.connect();
  const blocked = (n: number) => vi.waitFor(async () => {
    const result = await db.query(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'",
    );
    expect(result.rows[0].n).toBe(n);
  }, 2500);
  let joining: Promise<unknown> | undefined;
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM study_rooms WHERE id=$1 FOR UPDATE', [ids.roomId]);
    joining = ask(socket, 'room:join', ids);
    await blocked(1);
    const banning = remove('ban').then((res) => res.status);
    await blocked(2);
    await locker.query('COMMIT');
    await joining;
    expect(await banning).toBe(200);
    expect(await ask(socket, 'room:leave', ids)).toMatchObject({ code: 'NOT_IN_ROOM' });
    await closed();
  } finally {
    await locker.query('ROLLBACK');
    locker.release();
    await joining;
  }
});
