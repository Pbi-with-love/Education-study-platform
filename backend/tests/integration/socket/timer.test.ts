import { errors } from '../../helpers/boot.ts';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';
import { runJob } from '../../helpers/boot.ts';

async function room() {
  const owner = await register();
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const host = await connect(owner.token);
  const ask = (event: string, data = {}, socket = host) =>
    socket.timeout(6000).emitWithAck(event, { roomId, sessionId, ...data });
  expect(await ask('room:join')).toMatchObject({ ok: true });
  const command = (action: string, socket = host) => ask('pomodoro:' + action, { durationMinutes: 1.25 }, socket);
  const cycles = async () => (await db.query('SELECT * FROM pomodoro_cycles WHERE room_id=$1 ORDER BY started_at', [roomId])).rows;
  const segments = async () => (await db.query(`SELECT p.* FROM pomodoro_segments p
    JOIN pomodoro_cycles c ON c.id=p.cycle_id WHERE room_id=$1 ORDER BY p.started_at`, [roomId])).rows;
  // Shift the whole running stretch so its length is preserved.
  async function due() {
    await db.query(`WITH delta AS (
        SELECT id,ends_at-clock_timestamp()+interval '10 seconds' AS d FROM pomodoro_cycles
        WHERE room_id=$1 AND sync_status='running'
      ), shifted AS (
        UPDATE pomodoro_cycles c SET started_at=c.started_at-d,ends_at=c.ends_at-d FROM delta WHERE c.id=delta.id
      )
      UPDATE pomodoro_segments p SET started_at=started_at-d, ended_at=ended_at-d FROM delta WHERE cycle_id=delta.id`, [roomId]);
  }
  const events: unknown[] = [];
  host.on('pomodoro:sync', data => events.push(data)).on('pomodoro:ended', data => events.push(data));
  return { owner, roomId, sessionId, host, ask, command, cycles, segments, due, events };
}

const allowed: Record<string, string[]> = {
  none: ['start'], running: ['pause', 'cancel'], paused: ['resume', 'cancel'], due: [], ended: ['start'],
};
for (const state of Object.keys(allowed))
  test.each(['start', 'pause', 'resume', 'cancel'])(state + ' → %s', async action => {
    const { command, events, cycles, segments, due, roomId } = await room();
    if (state !== 'none') expect(await command('start')).toEqual({ ok: true });
    if (state === 'paused') expect(await command('pause')).toEqual({ ok: true });
    if (state === 'due' || state === 'ended') await due();
    if (state === 'ended') {
      await runJob('timer');
      await vi.waitFor(() => expect(events).toHaveLength(2));
    }
    events.length = 0;
    const before = [await cycles(), await segments()];
    const ack = await command(action);
    if (!allowed[state].includes(action)) {
      expect(ack).toMatchObject({ ok: false, code: 'INVALID_STATE' });
      expect([await cycles(), await segments()]).toEqual(before);
      expect(events).toEqual([]);
      return;
    }
    expect(ack).toEqual({ ok: true });
    const rows = await cycles();
    const parts = await segments();
    const cycle = rows.at(-1);
    const part = parts.at(-1);
    expect(rows).toHaveLength(before[0].length + Number(action === 'start'));
    expect(parts).toHaveLength(before[1].length + Number(['start','resume'].includes(action)));
    expect(part.cycle_id).toBe(cycle.id);
    expect(cycle.duration_minutes).toBe(2);
    if (action === 'cancel') {
      expect(cycle).toMatchObject({ sync_status: 'cancelled', ended_at: expect.any(Date) });
      expect(part.ended_at).toEqual(state === 'paused' ? before[1][0].ended_at : cycle.ended_at);
      expect(events).toEqual([{ roomId }]);
    } else {
      const paused = action === 'pause';
      expect(cycle).toMatchObject({ sync_status: paused ? 'paused' : 'running',
        ends_at: paused ? null : expect.any(Date), remaining_ms: paused ? expect.any(Number) : null });
      expect(part.ended_at).toEqual(paused ? expect.any(Date) : null);
      if (paused) expect(Math.abs(+before[0][0].ends_at - +part.ended_at - cycle.remaining_ms)).toBeLessThanOrEqual(1);
      else expect(+cycle.ends_at - +part.started_at).toBe(action === 'start' ? 75000 : before[0][0].remaining_ms);
      expect(events).toEqual([{ roomId, cycleType: 'focus', status: cycle.sync_status,
        endsAt: cycle.ends_at?.getTime() ?? null, remainingMs: cycle.remaining_ms }]);
    }
  });

test('two rooms finish once at their deadlines, preserving both stretches', async () => {
  const rooms = [await room(), await room()];
  for (const r of rooms) {
    for (const action of ['start','pause','resume']) expect(await r.command(action)).toEqual({ ok: true });
    r.events.length = 0;
  }
  await runJob('timer');
  for (const r of rooms) {
    expect((await r.cycles())[0].sync_status).toBe('running');
    expect(r.events).toEqual([]);
    await r.due();
  }
  await runJob('timer');
  await runJob('timer');
  for (const r of rooms) {
    await r.ask('room:join');
    expect(r.events).toEqual([{ roomId: r.roomId, cycleType: 'focus' }]);
    expect((await db.query(`SELECT sync_status, c.ended_at=ends_at AND max(p.ended_at)=ends_at AS exact,
      min(p.started_at)=c.started_at AS aligned, count(p.ended_at)::int AS n,
      abs(sum(extract(epoch from p.ended_at-p.started_at))-75)<=0.001 AS duration
      FROM pomodoro_cycles c JOIN pomodoro_segments p ON p.cycle_id=c.id WHERE room_id=$1 GROUP BY c.id`,
      [r.roomId])).rows).toEqual([{ sync_status: 'completed', exact: true, aligned: true, n: 2, duration: true }]);
  }
});

test('segment failure rolls back only its cycle and the next tick retries', async () => {
  const a = await room(), b = await room();
  for (const r of [a,b]) {
    await r.command('start');
    await r.due();
    r.events.length = 0;
  }
  const id = (await a.cycles())[0].id;
  const log = errors();
  try {
    await db.query(`CREATE FUNCTION fail_segment() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'segment failed'; END $$;
      CREATE TRIGGER fail_segment BEFORE UPDATE ON pomodoro_segments FOR EACH ROW
      WHEN (OLD.cycle_id='${id}') EXECUTE FUNCTION fail_segment()`);
    await runJob('timer');
    await a.ask('room:join');
    expect(log().length).toBeGreaterThan(0);
    expect(a.events).toEqual([]);
    expect((await a.cycles())[0].sync_status).toBe('running');
    expect((await a.segments())[0].ended_at).toBeNull();
    await vi.waitFor(() => expect(b.events).toEqual([{ roomId: b.roomId, cycleType: 'focus' }]));
  } finally {

    await db.query('DROP FUNCTION IF EXISTS fail_segment() CASCADE');
  }
  await runJob('timer');
  await vi.waitFor(() => expect(a.events).toEqual([{ roomId: a.roomId, cycleType: 'focus' }]));
  expect((await a.cycles())[0].sync_status).toBe('completed');
});

test.each(['starts','pause vs timer','start vs leave'])('locked race: %s', async race => {
  const r = await room();
  const tab = await connect(r.owner.token);
  let leaving = r.host;
  if (race === 'start vs leave') {
    const member = await register();
    await api.post('/api/rooms/' + r.roomId + '/join').set(member.auth).expect(200);
    leaving = await connect(member.token);
    expect(await r.ask('room:join', {}, leaving)).toMatchObject({ ok: true });
    expect(await r.ask('room:leave')).toEqual({ ok: true, data: { state: 'released' } });
  }
  expect(await r.ask('room:join', { lurk: race === 'start vs leave' }, tab)).toMatchObject({ ok: true });
  const due = race === 'pause vs timer';
  if (due) {
    await r.command('start');
    await r.due();
    r.events.length = 0;
  }
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query(due ? 'SELECT id FROM pomodoro_cycles WHERE room_id=$1 FOR NO KEY UPDATE'
      : 'SELECT id FROM room_sessions WHERE room_id=$1 FOR NO KEY UPDATE', [r.roomId]);
    const first = due ? r.command('pause') : r.command('start', tab);
    const second = due ? runJob('timer') : race === 'starts' ? r.command('start') : r.ask('room:leave', {}, leaving);
    try {
      await vi.waitFor(async () => expect((await db.query(`SELECT pid FROM pg_stat_activity
        WHERE datname=current_database() AND wait_event_type='Lock'`)).rows.length).toBeGreaterThanOrEqual(2), 2500);
    } finally {
      await lock.query('COMMIT');
      await Promise.allSettled([first, second]);
    }
    const answers = await Promise.all([first, second]);
    if (due) {
      expect(answers[0]).toMatchObject({ code: 'INVALID_STATE' });
      await r.ask('room:join');
      expect(r.events).toEqual([{ roomId: r.roomId, cycleType: 'focus' }]);
      expect((await r.cycles())[0].sync_status).toBe('completed');
    } else if (race === 'starts') {
      expect(answers).toEqual(expect.arrayContaining([{ ok: true }, expect.objectContaining({ code: 'INVALID_STATE' })]));
      expect(await r.cycles()).toHaveLength(1);
      expect(await r.segments()).toEqual([expect.objectContaining({ ended_at: null })]);
    } else {
      expect(answers[1]).toEqual({ ok: true, data: { state: 'released' } });
      expect(answers[0].ok || answers[0].code === 'INVALID_STATE').toBe(true);
      expect((await r.cycles()).every(c => c.sync_status === 'cancelled')).toBe(true);
      expect((await r.segments()).every(p => p.ended_at)).toBe(true);
      expect((await db.query('SELECT ended_at FROM room_sessions WHERE id=$1', [r.sessionId])).rows[0].ended_at).toBeTruthy();
    }
  } finally {
    lock.release(true);
  }
});

test.each(['leave','stale','kick','close','due','paused'])('session end by %s', async reason => {
  const r = await room();
  const member = await register();
  const path = '/api/rooms/' + r.roomId;
  await api.post(path + '/join').set(member.auth).expect(200);
  const guest = await connect(member.token);
  await r.ask('room:join', {}, guest);
  await r.ask('room:leave');
  await r.ask('room:join', { lurk: true });
  await r.ask('room:phase:set', { phase: 'SOLUTION' });
  await r.command('start');
  if (reason === 'due') await r.due();
  if (reason === 'paused') await r.command('pause');
  r.events.length = 0;
  const phases: unknown[] = [];
  r.host.on('room:phase:changed', data => phases.push(data));
  if (reason === 'kick')
    await api.patch(path + '/members/' + member.user.id).set(r.owner.auth).send({ action: 'kick' }).expect(200);
  else if (reason === 'close') expect(await r.ask('room:close')).toEqual({ ok: true });
  else if (reason === 'stale') {
    const dropped = waitFor(r.host, 'participant:updated');
    guest.disconnect();
    await dropped;
    await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '1 minute',
      last_seen_at=last_seen_at-interval '1 minute' WHERE session_id=$1 AND left_at IS NULL`, [r.sessionId]);
    await runJob('attendance');
  } else expect(await r.ask('room:leave', {}, guest)).toEqual({ ok: true, data: { state: 'released' } });
  await runJob('timer');
  const cycle = (await r.cycles())[0];
  const segment = (await r.segments())[0];
  const end = (await db.query('SELECT ended_at FROM room_sessions WHERE id=$1', [r.sessionId])).rows[0].ended_at;
  expect(end).toBeInstanceOf(Date);
  expect(cycle.sync_status).toBe(reason === 'due' ? 'completed' : 'cancelled');
  expect(+cycle.ended_at).toBe(reason === 'due' ? +cycle.ends_at : Math.max(+cycle.started_at, +end));
  if (reason === 'paused') expect(+segment.ended_at).toBeLessThanOrEqual(+cycle.ended_at);
  else expect(segment.ended_at).toEqual(cycle.ended_at);
  if (reason === 'close') {
    expect(r.events).toEqual([]);
    expect(phases).toEqual([]);
  } else {
    await r.ask('room:join', { lurk: true });
    expect(r.events).toEqual([{ roomId: r.roomId, ...(reason === 'due' ? { cycleType: 'focus' } : {}) }]);
    expect(phases).toEqual([{ roomId: r.roomId, phase: 'PROBLEM' }]);
    for (const event of ['room:phase:set','pomodoro:start'])
      expect(await r.ask(event, { phase: 'SOLUTION' })).toMatchObject({ code: 'INVALID_STATE' });
    await r.ask('room:leave');
    expect((await r.ask('room:join')).data).toMatchObject({ phase: 'PROBLEM', timer: null });
  }
});
