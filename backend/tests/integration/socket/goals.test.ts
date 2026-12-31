import { expect, test, vi } from 'vitest';
import { api, db, register, vacate } from '../../helpers/fixtures.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';
import { runJob } from '../../helpers/boot.ts';

type Client = Awaited<ReturnType<typeof connect>>;
type Goal = { id: string; text: string; done: boolean };
const ask = (socket: Client, event: string, data: object) => socket.timeout(3000).emitWithAck(event, data);
const set = (socket: Client, roomId: string, goals: object[]) => ask(socket, 'goal:set', { roomId, goals });
const tick = (socket: Client, roomId: string, goalId: string, done = true) =>
  ask(socket, 'goal:toggle', { roomId, goalId, done });
const item = { text: 'one' };
async function seed(socket: Client, roomId: string, peer?: Client) {
  const updates = (peer ? [socket, peer] : [socket]).map(client =>
    waitFor<{ goals: Goal[] }>(client, 'goal:updated'));
  expect(await set(socket, roomId, [item])).toEqual({ ok: true });
  const [sender, other] = await Promise.all(updates);
  if (peer) expect(other).toEqual(sender);
  return sender.goals[0].id;
}
const completions = async (session: string) => (await db.query(
  "SELECT room_id,user_id,payload FROM domain_events WHERE type='goal.completed' AND session_id=$1", [session])).rows;

test('replace, trim, edit, swap 1 and 3 and remove across the room', async () => {
  const { host, guest, account, ids } = await setup();
  const { roomId } = ids;
  const viewer = await register();
  await api.post('/api/rooms/' + roomId + '/join').set(viewer.auth).expect(200);
  const tab = await connect(account.token), watch = await connect(viewer.token);
  await ask(tab, 'room:join', ids);
  await vacate(viewer); // Watch and a held chair exclude each other (091)
  await ask(watch, 'room:join', { ...ids, lurk: true });
  const logs = [host, guest, watch, tab].map(socket => {
    const log: { roomId: string; userId: string; goals: Goal[] }[] = [];
    socket.on('goal:updated', event => log.push(event));
    return log;
  });
  const long = 'a'.repeat(200);
  expect(await set(host, roomId, [item, { text: ' two ' }, { text: long }])).toEqual({ ok: true });
  const [a,b,c] = logs[0][0].goals;
  expect([a,b,c]).toEqual(['one','two',long].map(text => ({ id: expect.any(String), done: false, text })));
  await tick(host, roomId, a.id);
  await set(host, roomId, [c,b,{ id: a.id, text: 'edited' }]);
  await set(host, roomId, [c, { text: 'new' }]);
  const lists = [[a,b,c], [{ ...a, done: true },b,c], [c,b,{ ...a, done: true, text: 'edited' }],
    [c,{ text: 'new', done: false, id: expect.any(String) }]];
  for (const log of logs) await vi.waitFor(() =>
    expect(log).toEqual(lists.map(goals => ({ roomId, userId: account.user.id, goals }))));
  expect(await tick(host, roomId, a.id)).toMatchObject({ code: 'GOAL_NOT_FOUND' });
});

test('bad lists, foreign IDs and repeated ticks are silent and atomic', async () => {
  const { host, guest, ids: { roomId } } = await setup();
  const id = await seed(host, roomId, guest), foreign = await seed(guest, roomId, host);
  expect(foreign).not.toBe(id);
  const before = async () => (await db.query('SELECT *,xmin FROM session_goals WHERE id=$1', [id])).rows;
  const original = await before();
  const log = vi.fn();
  host.on('goal:updated', log);
  for (const goals of [[], Array(4).fill(item), [{ text: ' ' }], [{ text: 'a'.repeat(201) }],
    [{ ...item, id }, { ...item, id }]])
    expect(await set(host, roomId, goals)).toMatchObject({ code: 'INVALID_INPUT' });
  expect(await set(host, roomId, [item, { ...item, id: foreign }])).toMatchObject({ code: 'GOAL_NOT_FOUND' });
  expect(await tick(host, roomId, foreign)).toMatchObject({ code: 'GOAL_NOT_FOUND' });
  expect(await tick(host, roomId, id, false)).toEqual({ ok: true });
  expect(log).not.toHaveBeenCalled();
  expect(await before()).toEqual(original);
});

test('tick untick retick records only first completion', async () => {
  const { host, account, ids: { roomId, sessionId } } = await setup();
  const goalId = await seed(host, roomId);
  const stamp = async () => (await db.query('SELECT first_done_at FROM session_goals WHERE id=$1', [goalId])).rows[0].first_done_at;
  await tick(host, roomId, goalId);
  const first = await stamp();
  expect(first).toBeInstanceOf(Date);
  for (const done of [false,true]) {
    expect(await tick(host, roomId, goalId, done)).toEqual({ ok: true });
    expect(await stamp()).toEqual(first);
  }
  expect(await completions(sessionId)).toEqual([{ room_id: roomId, user_id: account.user.id, payload: { goalId } }]);
});

test('event rejection rolls back tick and broadcast', async () => {
  const { host, ids: { roomId } } = await setup();
  const id = await seed(host, roomId);
  const log = vi.fn();
  host.on('goal:updated', log);
  try {
    await db.query(`CREATE FUNCTION refuse_goal() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'blocked'; END $$;
      CREATE TRIGGER refuse_goal BEFORE INSERT ON domain_events FOR EACH ROW
      WHEN (NEW.type='goal.completed') EXECUTE FUNCTION refuse_goal()`);
    expect(await tick(host, roomId, id)).toMatchObject({ code: 'INTERNAL' });
    expect((await db.query('SELECT is_done,first_done_at FROM session_goals WHERE id=$1', [id])).rows)
      .toEqual([{ is_done: false, first_done_at: null }]);
    expect(log).not.toHaveBeenCalled();
  } finally {
    await db.query('DROP FUNCTION IF EXISTS refuse_goal() CASCADE');
  }
});

test.each(['double tick','end'])('locked session race %s', async mode => {
  const { host, account, ids } = await setup();
  const { roomId, sessionId } = ids;
  const tab = await connect(account.token);
  await ask(tab, 'room:join', ids);
  const id = await seed(host, roomId);
  const locker = await db.connect();
  const updates = vi.fn();
  host.on('goal:updated', updates);
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM room_sessions WHERE id=$1 FOR NO KEY UPDATE', [sessionId]);
    const both = Promise.all([tick(host, roomId, id), mode === 'end' ? set(tab, roomId, [item]) : tick(tab, roomId, id)]);
    await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
      WHERE datname=current_database() AND wait_event_type='Lock' AND query ILIKE '%room_sessions%'`)).rows)
      .toHaveLength(2), 2000);
    if (mode === 'end') await locker.query('UPDATE room_sessions SET ended_at=clock_timestamp() WHERE id=$1', [sessionId]);
    await locker.query('COMMIT');
    for (const ack of await both) expect(ack).toMatchObject(mode === 'end' ? { code: 'INVALID_STATE' } : { ok: true });
    expect(await completions(sessionId)).toHaveLength(mode === 'end' ? 0 : 1);
    expect(updates).toHaveBeenCalledTimes(mode === 'end' ? 0 : 1);
  } finally {
    locker.release(true);
  }
});

test('snapshot retains departed and returning goals but next session rejects old IDs', async () => {
  const { host, guest, ids } = await setup();
  const { roomId } = ids;
  const id = await seed(host, roomId, guest);
  expect(await seed(guest, roomId, host)).not.toBe(id);
  const snapshot = async (socket: Client, lurk = false) => (await ask(socket, 'room:join', { ...ids, lurk })).data;
  const goals = (await snapshot(guest)).goals;
  expect(goals).toHaveLength(2);
  await ask(host, 'room:leave', ids);
  expect((await snapshot(guest)).goals).toEqual(goals);
  expect((await snapshot(host)).goals).toEqual(goals);
  await ask(host, 'room:leave', ids);
  await ask(guest, 'room:leave', ids);
  expect(await snapshot(guest, true)).toMatchObject({ sessionId: null, goals: [] });
  expect(await snapshot(host)).toMatchObject({ sessionId: expect.not.stringMatching(ids.sessionId), goals: [] });
  expect(await tick(host, roomId, id)).toMatchObject({ code: 'GOAL_NOT_FOUND' });
  expect(await set(host, roomId, [{ id, ...item }])).toMatchObject({ code: 'GOAL_NOT_FOUND' });
});

test.each(['leave','kick','stale','close'])('viewer sees session end exactly once except close via %s', async mode => {
  const { host, guest, account, ids } = await setup();
  const path = '/api/rooms/' + ids.roomId;
  const guestId = (await db.query('SELECT user_id FROM session_participants WHERE session_id=$1 AND user_id<>$2',
    [ids.sessionId, account.user.id])).rows[0].user_id;
  await ask(host, 'room:leave', ids);
  await ask(host, 'room:join', { ...ids, lurk: true });
  const events: unknown[] = [];
  host.on('session:ended', event => events.push(event));
  if (mode === 'close') {
    const closed = waitFor(host, 'room:closed');
    await api.post(path + '/close').set(account.auth).expect(200);
    await closed;
  } else {
    if (mode === 'kick') await api.patch(path + '/members/' + guestId).set(account.auth).send({ action: 'kick' }).expect(200);
    if (mode === 'leave') await ask(guest, 'room:leave', ids);
    if (mode === 'stale') {
      const dropped = waitFor(host, 'participant:updated');
      guest.disconnect();
      await dropped;
      await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '1 minute',
        last_seen_at=last_seen_at-interval '1 minute' WHERE session_id=$1 AND left_at IS NULL`, [ids.sessionId]);
      await runJob('attendance');
    }
    await ask(host, 'room:join', { ...ids, lurk: true });
  }
  expect(events).toEqual(mode === 'close' ? [] : [ids]);
});

test('database bounds positions and defers uniqueness until commit', async () => {
  const { host, account, ids } = await setup();
  await seed(host, ids.roomId);
  const insert = 'INSERT INTO session_goals(session_id,user_id,position,body) VALUES($1,$2,$3,\'extra\')';
  const values = [ids.sessionId, account.user.id];
  for (const n of [0,4]) await expect(db.query(insert, [...values,n])).rejects.toMatchObject({ code: '23514' });
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(insert, [...values,1]);
    await expect(client.query('COMMIT')).rejects.toMatchObject({ code: '23505' });
  } finally {
    client.release(true);
  }
});
