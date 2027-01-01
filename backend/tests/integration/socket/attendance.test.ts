import { errors } from '../../helpers/boot.ts';
import { runJob } from '../../helpers/boot.ts';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

type Client = Awaited<ReturnType<typeof connect>>;
const ask = (socket: Client, event: string, data: object) => socket.timeout(6000).emitWithAck(event, data);

async function fixture() {
  const owner = await register();
  const member = await register();
  const room = await createRoom(owner);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const path = '/api/rooms/' + room.id;
  const join = (requestId?: string) => api.post(path + '/join').set(member.auth).send({ requestId }).expect(200);
  const requestId = crypto.randomUUID();
  await join(requestId);
  const host = await connect(owner.token);
  const guest = await connect(member.token);
  expect(await ask(host, 'room:join', ids)).toMatchObject({ ok: true });
  return { owner, member, ids, path, host, guest, join, requestId };
}

async function stays(roomId: string) {
  return (await db.query(
    `SELECT p.*, s.ended_at, p.left_at=p.last_seen_at AS exact,
     p.left_at=s.ended_at AS last, p.last_seen_at>p.joined_at AS seen
     FROM session_participants p JOIN room_sessions s ON s.id=p.session_id
     WHERE s.room_id=$1 ORDER BY p.joined_at`, [roomId])).rows;
}
async function age(session: string, seconds = 31) {
  await db.query("UPDATE room_sessions SET started_at=started_at-$2*interval '1 second' WHERE id=$1", [session, seconds]);
  await db.query(`UPDATE session_participants SET joined_at=joined_at-$2*interval '1 second',
    last_seen_at=last_seen_at-$2*interval '1 second' WHERE session_id=$1`, [session, seconds]);
}
test('disconnect refreshes grace and expiry announces only seen stays', async () => {
  const { host, guest, member, ids } = await fixture();
  await ask(guest, 'room:join', ids);
  await age(ids.sessionId);
  const away = waitFor(host, 'participant:updated');
  guest.disconnect();
  expect(await away).toMatchObject({ participant: { connected: false, socketId: null } });
  await runJob('attendance');
  expect((await stays(ids.roomId))[1].left_at).toBeNull();
  await age(ids.sessionId);
  const left = waitFor(host, 'participant:left');
  await runJob('attendance');
  expect(await left).toEqual({ roomId: ids.roomId, userId: member.user.id });
  expect((await stays(ids.roomId))[1]).toMatchObject({ exact: true, ended_at: null });
  const before = (await stays(ids.roomId))[0].last_seen_at;
  host.disconnect();
  await vi.waitFor(async () => expect(+(await stays(ids.roomId))[0].last_seen_at).toBeGreaterThan(+before));
  await age(ids.sessionId);
  await runJob('attendance');
  expect((await stays(ids.roomId))[0]).toMatchObject({ exact: true, last: true });
});

test('short drop continues over HTTP and socket, long drop replaces the row before the next tick', async () => {
  const { host, guest, member, ids, join } = await fixture();
  await ask(guest, 'room:join', ids);
  const left = vi.fn();
  host.on('participant:left', left);
  const off = waitFor(host, 'participant:updated');
  guest.io.engine.close();
  expect(await off).toMatchObject({ participant: { connected: false } });
  await join();
  const on = waitFor(host, 'participant:updated');
  const next = await connect(member.token);
  await ask(next, 'room:join', ids);
  expect(await on).toMatchObject({ participant: { connected: true, socketId: next.id } });
  expect(left).not.toHaveBeenCalled();
  expect(await stays(ids.roomId)).toHaveLength(2);
  const dropped = waitFor(host, 'participant:updated');
  next.io.engine.close();
  await dropped;
  await age(ids.sessionId);
  expect((await ask(await connect(member.token), 'room:join', ids)).ok).toBe(true);
  const rows = await stays(ids.roomId);
  expect(rows).toHaveLength(3);
  expect(rows[1].exact).toBe(true);
  expect(rows[2].left_at).toBeNull();
});

test('only the last visible tab can leave', async () => {
  const { host, owner, ids, path } = await fixture();
  const tab = await connect(owner.token);
  await ask(tab, 'room:join', ids);
  await api.post(path + '/leave').set(owner.auth).send(ids).expect(200);
  await ask(host, 'room:leave', ids);
  expect((await stays(ids.roomId))[0].left_at).toBeNull();
  await ask(tab, 'room:leave', ids);
  expect((await stays(ids.roomId))[0].left_at).toBeTruthy();
});

test('one statement renews every visible room, skips viewers and failure prevents sweeping', async () => {
  const a = await fixture();
  const b = await fixture();
  await ask(a.guest, 'room:join', a.ids);
  await ask(a.guest, 'room:leave', a.ids);
  await ask(a.guest, 'room:join', { ...a.ids, lurk: true });
  const viewer = (await stays(a.ids.roomId))[1];
  expect(viewer.left_at).toBeTruthy();
  await age(a.ids.sessionId);
  await age(b.ids.sessionId);
  await db.query(`CREATE TABLE beat_log (n int);
    CREATE FUNCTION log_beat() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      INSERT INTO beat_log VALUES (1); RETURN NULL; END $$;
    CREATE TRIGGER beat AFTER UPDATE OF last_seen_at ON session_participants
    FOR EACH STATEMENT EXECUTE FUNCTION log_beat()`);
  const log = errors();
  try {
    await db.query(`ALTER TABLE session_participants ADD CONSTRAINT fail_beat
      CHECK (last_seen_at < '2000-01-01' OR left_at IS NOT NULL) NOT VALID`);
    await runJob('attendance');
    expect(log()).toContainEqual(expect.objectContaining({ msg: '[job attendance]', err: expect.anything() }));
    expect((await stays(b.ids.roomId))[1].left_at).toBeNull();
    await db.query('ALTER TABLE session_participants DROP CONSTRAINT fail_beat');
    await runJob('attendance');
    expect((await db.query('SELECT * FROM beat_log')).rows).toHaveLength(1);
    for (const { ids } of [a, b]) {
      const [host, other] = await stays(ids.roomId);
      expect(host.left_at).toBeNull();
      expect(+host.last_seen_at).toBeGreaterThan(+host.joined_at + 30000);
      expect(other.left_at).toBeTruthy();
    }
    expect(+(await stays(a.ids.roomId))[1].last_seen_at).toBe(+viewer.last_seen_at - 31000);
  } finally {

    await db.query(`ALTER TABLE session_participants DROP CONSTRAINT IF EXISTS fail_beat;
      DROP FUNCTION log_beat() CASCADE; DROP TABLE beat_log`);
  }
});

test('whole-room drop preserves session, timer and phase', async () => {
  const { host, guest, owner, ids } = await fixture();
  await ask(guest, 'room:join', ids);
  await ask(host, 'room:phase:set', { ...ids, phase: 'SOLUTION' });
  await ask(host, 'pomodoro:start', ids);
  const before = await stays(ids.roomId);
  host.io.engine.close();
  guest.io.engine.close();
  await vi.waitFor(async () => {
    const rows = await stays(ids.roomId);
    expect(rows.every((r, i) => +r.last_seen_at > +before[i].last_seen_at)).toBe(true);
  });
  const next = await connect(owner.token);
  expect((await ask(next, 'room:join', ids)).data).toMatchObject({
    ...ids, phase: 'SOLUTION', timer: { status: 'running' },
  });
  expect((await stays(ids.roomId)).map((r) => r.id)).toEqual(before.map((r) => r.id));
  await ask(next, 'pomodoro:cancel', ids);
});

test.each(['job', 'join', 'close'])('ten-hour outage is excluded on %s', async (action) => {
  const owner = await register();
  const room = await createRoom(owner);
  const path = '/api/rooms/' + room.id;
  await age(room.activeSessionId, 36000);
  if (action === 'job') await runJob('attendance');
  else await api.post(path + '/' + action).set(owner.auth).expect(200);
  const rows = await stays(room.id);
  expect(rows[0]).toMatchObject({ exact: true, last: true, seen: false });
  if (action === 'join') expect(rows[1].session_id).not.toBe(room.activeSessionId);
});

test('viewer needs no place, stays after kick ends session and cannot restore a kicked stay', async () => {
  const { host, guest, owner, member, ids, path } = await fixture();
  await ask(guest, 'room:join', ids);
  await db.query('UPDATE study_rooms SET max_capacity=2 WHERE id=$1', [ids.roomId]);
  await ask(host, 'room:leave', ids);
  const other = await register();
  const requestId = crypto.randomUUID();
  await api.post(path + '/join').set(other.auth).send({ requestId }).expect(200);
  expect((await ask(host, 'room:join', { ...ids, lurk: true })).data.viewerCount).toBe(1);
  await api.delete('/api/library/entries/' + requestId).set(other.auth)
    .expect(200, { ok: true, entry: { requestId, state: 'released' } });
  const left = waitFor(host, 'participant:left');
  await api.patch(path + '/members/' + member.user.id).set(owner.auth).send({ action: 'kick' }).expect(200);
  expect(await left).toMatchObject({ userId: member.user.id });
  expect((await stays(ids.roomId))[1].last).toBe(true);
  expect(await ask(guest, 'room:join', ids)).toMatchObject({ code: 'NOT_A_MEMBER' });
  expect((await ask(host, 'room:join', { ...ids, lurk: true })).data).toMatchObject({
    sessionId: null, participants: [], viewerCount: 1,
  });
  expect(await ask(host, 'room:leave', ids)).toEqual({ ok: true, data: { state: 'released' } });
});

test.each([true, false])('last leave races entry, same user=%s', async (same) => {
  const { host, guest, owner, member, ids, requestId } = await fixture();
  await api.delete('/api/library/entries/' + requestId).set(member.auth)
    .expect(200, { ok: true, entry: { requestId, state: 'released' } });
  const next = same ? await connect(owner.token) : guest;
  const locker = await db.connect();
  const blocked = (n: number) => vi.waitFor(async () => {
    const locks = await db.query(`SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname=current_database() AND wait_event_type='Lock'`);
    expect(locks.rows[0].n).toBe(n);
  }, 2500);
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM room_sessions WHERE id=$1 FOR NO KEY UPDATE', [ids.sessionId]);
    const leaving = ask(host, 'room:leave', ids);
    await blocked(1);
    const joining = ask(next, 'room:join', ids);
    await blocked(2);
    await locker.query('COMMIT');
    expect((await leaving).ok).toBe(true);
    const { data } = await joining;
    expect((await stays(ids.roomId)).filter((r) => !r.left_at)).toEqual([expect.objectContaining({
      session_id: data.sessionId, ended_at: null, user_id: (same ? owner : member).user.id,
    })]);
  } finally {
    locker.release(true);
  }
});

test.each(['kick', 'ban'])('%s cancels disconnect grace', async (action) => {
  const { host, guest, owner, member, ids, path } = await fixture();
  await ask(guest, 'room:join', ids);
  const away = waitFor(host, 'participant:updated');
  guest.io.engine.close();
  await away;
  const left = waitFor(host, 'participant:left');
  await api.patch(path + '/members/' + member.user.id).set(owner.auth).send({ action }).expect(200);
  expect(await left).toEqual({ roomId: ids.roomId, userId: member.user.id });
  const next = await connect(member.token);
  expect(await ask(next, 'room:join', ids)).toMatchObject({
    code: action === 'kick' ? 'NOT_A_MEMBER' : 'BANNED',
  });
  expect((await stays(ids.roomId))[1].left_at).toBeTruthy();
  expect((await ask(host, 'room:join', ids)).data.participants).toHaveLength(1);
});
