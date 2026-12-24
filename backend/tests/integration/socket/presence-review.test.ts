import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, test, vi } from 'vitest';
import { runJob } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';

async function observeDeparture() {
  const { host, guest, ids } = await setup();
  const socketId = guest.id;
  const left = vi.fn();
  const presence = vi.fn();
  const changed = vi.fn();
  host.on('room:user-left', left).on('room:presence', presence)
    .on('participant:left', changed).on('participant:updated', changed);
  const legacy = () => vi.waitFor(() => {
    expect(left).toHaveBeenCalledWith({ roomId: ids.roomId, socketId });
    expect(presence).toHaveBeenCalledWith({
      roomId: ids.roomId, participants: [expect.objectContaining({ socketId: host.id })],
    });
  });
  return { guest, ids, legacy, changed };
}

test('a blocked disconnect removes the legacy tile before the room lock is released', async () => {
  const { guest, ids, legacy, changed } = await observeDeparture();
  const locker = await db.connect();
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM study_rooms WHERE id=$1 FOR UPDATE', [ids.roomId]);
    guest.io.engine.close();
    await vi.waitFor(async () => {
      const locks = await locker.query(
        'SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))',
      );
      expect(locks.rowCount).toBeGreaterThan(0);
    });
    await legacy();
    expect(changed).not.toHaveBeenCalled();
  } finally {
    await locker.query('ROLLBACK');
    locker.release();
  }
  await vi.waitFor(() => expect(changed).toHaveBeenCalledWith(
    expect.objectContaining({ participant: expect.objectContaining({ connected: false }) }),
  ));
});

test.each(['disconnect', 'room:leave'])('%s removes the legacy tile even if the write fails', async (event) => {
  const { guest, ids, legacy, changed } = await observeDeparture();
  await db.query(`CREATE FUNCTION reject_departure() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'test departure failure'; END $$;
    CREATE TRIGGER reject_departure BEFORE UPDATE ON session_participants
    FOR EACH ROW WHEN (OLD.session_id='${ids.sessionId}') EXECUTE FUNCTION reject_departure()`);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    if (event === 'disconnect') guest.io.engine.close();
    else expect(await guest.timeout(3000).emitWithAck(event, ids)).toMatchObject({ code: 'INTERNAL' });
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[socket ' + event + ']', expect.anything()));
    await legacy();
    expect(changed).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
    await db.query('DROP FUNCTION reject_departure() CASCADE');
  }
});

test('HTTP leave ignores a valid but unrelated session UUID', async () => {
  const owner = await register();
  const room = await createRoom(owner);
  await api.post('/api/rooms/' + room.id + '/leave').set(owner.auth)
    .send({ sessionId: crypto.randomUUID() }).expect(200);
  expect((await db.query('SELECT left_at FROM session_participants WHERE session_id=$1',
    [room.activeSessionId])).rows).toEqual([{ left_at: expect.any(Date) }]);
});

async function age(sessionIds: string[]) {
  await db.query("UPDATE room_sessions SET started_at=started_at-interval '10 hours' WHERE id=ANY($1)", [sessionIds]);
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '10 hours',
    last_seen_at=last_seen_at-interval '10 hours' WHERE session_id=ANY($1)`, [sessionIds]);
}

test('a failure in the first stale room does not prevent sweeping the next one', async () => {
  const owner = await register();
  const sessions = [(await createRoom(owner)).activeSessionId, (await createRoom(owner)).activeSessionId];
  await age(sessions);
  // nextval survives rollback, so the first of these rooms fails regardless of scan order.
  await db.query(`CREATE SEQUENCE sweep_attempt;
    CREATE FUNCTION fail_first_room() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF nextval('sweep_attempt')=1 THEN RAISE EXCEPTION 'test sweep failure'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER fail_first_room BEFORE UPDATE OF left_at ON session_participants
    FOR EACH ROW WHEN (OLD.session_id IN ('${sessions[0]}','${sessions[1]}')) EXECUTE FUNCTION fail_first_room()`);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await runJob('attendance');
    expect(log).toHaveBeenCalled();
    const result = await db.query(
      'SELECT left_at IS NOT NULL AS closed FROM session_participants WHERE session_id=ANY($1) ORDER BY closed',
      [sessions],
    );
    expect(result.rows).toEqual([{ closed: false }, { closed: true }]);
  } finally {
    log.mockRestore();
    await db.query('DROP FUNCTION fail_first_room() CASCADE; DROP SEQUENCE sweep_attempt');
  }
});

test('an idle postgres connection can be terminated without crashing the process', async () => {
  const { stdout, stderr } = await promisify(execFile)(process.execPath, ['--input-type=module', '--eval', `
    import pg from 'pg';
    import { createPool } from './src/platform/db.ts';
    const pool = createPool(process.env.DATABASE_URL, false);
    const control = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await control.connect();
    const { rows: [{ pid }] } = await pool.query('SELECT pg_backend_pid() AS pid');
    const removed = new Promise(resolve => pool.once('remove', resolve));
    await control.query('SELECT pg_terminate_backend($1)', [pid]);
    await removed;
    const result = await pool.query('SELECT pg_backend_pid() <> $1 AS replaced', [pid]);
    console.log(result.rows[0].replaced);
    await pool.end();
    await control.end();
  `], { timeout: 8000 });
  expect(stdout.trim()).toBe('true');
  expect(stderr.trim()).not.toBe('');
  expect(stderr).not.toMatch(/postgres:\/\/|127\.0\.0\.1|education_online_test/);
});

async function solo() {
  const owner = await register();
  const room = await createRoom(owner);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const host = await connect(owner.token);
  function ask(event: string, extra = {}) {
    return host.timeout(3000).emitWithAck(event, { ...ids, ...extra });
  }
  expect((await ask('room:join')).ok).toBe(true);
  return { owner, ids, host, ask };
}

test('closing one of two visible tabs leaves the stay untouched', async () => {
  const { owner, ids, host } = await solo();
  const tab = await connect(owner.token);
  expect((await tab.timeout(3000).emitWithAck('room:join', ids)).ok).toBe(true);
  const rows = async () => (await db.query(
    'SELECT p.*,last_seen_at::text AS precise FROM session_participants p WHERE session_id=$1',
    [ids.sessionId])).rows;
  const before = await rows();
  const updated = waitFor(host, 'participant:updated');
  tab.disconnect();
  expect(await updated).toMatchObject({ participant: { socketId: host.id, connected: true } });
  expect(await rows()).toEqual(before);
});

test('a seen stay excludes a ten-hour outage', async () => {
  const { ids, host } = await solo();
  const seen = async () => (await db.query('SELECT last_seen_at::text AS stamp FROM session_participants WHERE session_id=$1',
    [ids.sessionId])).rows[0].stamp;
  const before = await seen();
  host.disconnect();
  await vi.waitFor(async () => expect(await seen()).not.toBe(before));
  await age([ids.sessionId]);
  await runJob('attendance');
  const result = await db.query(`SELECT last_seen_at>joined_at AS seen, left_at=last_seen_at AS exact,
    ended_at=left_at AS ended FROM session_participants JOIN room_sessions ON session_id=room_sessions.id
    WHERE session_id=$1`, [ids.sessionId]);
  expect(result.rows).toEqual([{ seen: true, exact: true, ended: true }]);
});

test('the next session starts with the default phase and no timer', async () => {
  const { ids, ask } = await solo();
  expect((await ask('room:phase:set', { phase: 'SOLUTION' })).ok).toBe(true);
  expect((await ask('pomodoro:start')).ok).toBe(true);
  expect((await ask('room:join')).data).toMatchObject({ phase: 'SOLUTION', timer: { status: 'running' } });
  expect((await ask('room:leave')).ok).toBe(true);
  const { data } = await ask('room:join');
  expect(data.sessionId).not.toBe(ids.sessionId);
  expect(data).toMatchObject({ phase: 'PROBLEM', timer: null });
});
