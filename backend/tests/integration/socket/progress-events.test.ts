import { runJob } from '../../helpers/boot.ts';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { connect, waitFor } from '../../helpers/socket.ts';
import { dayIn, noonZone } from '../../helpers/clock.ts';

const jobs = vi.hoisted(() => new Map<string, number>());
vi.mock('../../../src/platform/ticker.ts', async (original) => {
  const real = await original<typeof import('../../../src/platform/ticker.ts')>();
  return {
    createTicker(...args: Parameters<typeof real.createTicker>) {
      const ticker = real.createTicker(...args);
      const add: typeof ticker.add = (name, everyMs, work) => {
        jobs.set(name, everyMs);
        ticker.add(name, everyMs, work);
      };
      return { ...ticker, add };
    },
  };
});

type Account = Awaited<ReturnType<typeof register>>;
async function room() {
  const owner = await register();
  const attempts = new Map<Account, string>([[owner, crypto.randomUUID()]]);
  const created = await createRoom(owner, undefined, { requestId: attempts.get(owner) });
  const roomId: string = created.id, sessionId: string = created.activeSessionId;
  const path = '/api/rooms/' + roomId;
  // A repeated join keeps the key of the visit it repeats; a join after leaving needs a new one.
  const gone = new Set<string>();
  const join = (who: Account) => {
    // The creator's key belongs to the creation, so its repeated join sends none.
    if (who === owner) return api.post(path + '/join').set(who.auth).expect(200);
    let requestId = attempts.get(who);
    if (!requestId || gone.has(requestId)) attempts.set(who, requestId = crypto.randomUUID());
    return api.post(path + '/join').set(who.auth).send({ requestId }).expect(200);
  };
  const leave = (who: Account) => {
    const requestId = attempts.get(who)!;
    return api.delete('/api/library/entries/' + requestId).set(who.auth)
      .expect(res => { if (res.status === 200) gone.add(requestId); });
  };
  const socketOf = (who: Account) => connect(who.token);
  const host = await socketOf(owner);
  const ask = (event: string, data = {}, socket = host) =>
    socket.timeout(6000).emitWithAck(event, { roomId, sessionId, ...data });
  const events = async () => (await db.query(
    'SELECT type, room_id, session_id, user_id, payload FROM domain_events WHERE room_id=$1 ORDER BY id',
    [roomId])).rows;
  const list = async () => (await events()).map((e) => [e.type, e.user_id]);
  const stays = async (who: Account) => (await db.query(
    'SELECT joined_at, left_at FROM session_participants WHERE session_id=$1 AND user_id=$2 ORDER BY joined_at',
    [sessionId, who.user.id])).rows;
  const cycles = async () => (await db.query(
    'SELECT * FROM pomodoro_cycles WHERE room_id=$1 ORDER BY started_at', [roomId])).rows;
  // Move the running cycle and its segments into the past, keeping their length.
  async function due() {
    await db.query(`WITH delta AS (
        SELECT id, ends_at - clock_timestamp() + interval '10 seconds' AS d FROM pomodoro_cycles
        WHERE room_id=$1 AND sync_status='running'
      ), shifted AS (
        UPDATE pomodoro_cycles c SET started_at=c.started_at-d, ends_at=c.ends_at-d FROM delta WHERE c.id=delta.id
      )
      UPDATE pomodoro_segments p SET started_at=started_at-d, ended_at=ended_at-d FROM delta WHERE cycle_id=delta.id`,
      [roomId]);
  }
  return { owner, roomId, sessionId, path, join, leave, socketOf, host, ask, events, list, stays, cycles, due };
}
const same = (iso: unknown, date: Date) => {
  expect(typeof iso).toBe('string');
  expect(Math.abs(new Date(iso as string).getTime() - date.getTime())).toBeLessThanOrEqual(1);
};

test('create, join, repeated join, viewer and second tab', async () => {
  const r = await room();
  const owner = r.owner.user.id;
  expect(await r.list()).toEqual([['session.started', owner], ['session.joined', owner]]);
  const [, created] = await r.events();
  expect(created).toMatchObject({ room_id: r.roomId, session_id: r.sessionId });
  expect(Object.keys(created.payload)).toEqual(['joinedAt']);
  same(created.payload.joinedAt, (await r.stays(r.owner))[0].joined_at);

  expect((await r.ask('room:join')).ok).toBe(true);
  await r.join(r.owner);
  expect(await r.list()).toHaveLength(2);

  const member = await register();
  await r.join(member);
  await r.join(member);
  const tab = await r.socketOf(member);
  await r.ask('room:join', {}, tab);
  await r.ask('room:join', {}, tab);
  await r.ask('room:join', {}, await r.socketOf(member));
  expect(await r.list()).toEqual(
    [['session.started', owner], ['session.joined', owner], ['session.joined', member.user.id]]);

  // A member who is not in the session and only watches.
  const viewer = await register();
  await r.join(viewer);
  await r.leave(viewer).expect(200);
  const before = await r.list();
  expect((await r.ask('room:join', { lurk: true }, await r.socketOf(viewer))).ok).toBe(true);
  expect(await r.list()).toEqual(before);
});

test('leave writes one event per closed stay, the last one also ends the session', async () => {
  const r = await room();
  const member = await register();
  await r.join(member);
  await r.leave(member).expect(200);
  await r.leave(member).expect(200);
  const left = (await r.events()).filter((e) => e.type === 'session.left');
  expect(left).toEqual([expect.objectContaining({ user_id: member.user.id, session_id: r.sessionId })]);
  expect(Object.keys(left[0].payload).sort()).toEqual(['joinedAt', 'leftAt']);
  const [stay] = await r.stays(member);
  same(left[0].payload.joinedAt, stay.joined_at);
  same(left[0].payload.leftAt, stay.left_at);

  await r.leave(r.owner).expect(200);
  const events = await r.events();
  expect(events.slice(-2).map((e) => e.type)).toEqual(['session.left', 'session.ended']);
  const ended = events.at(-1)!;
  expect(ended).toMatchObject({ room_id: r.roomId, session_id: r.sessionId, user_id: null });
  same(ended.payload.endedAt,
    (await db.query('SELECT ended_at FROM room_sessions WHERE id=$1', [r.sessionId])).rows[0].ended_at);
});

test('a socket join that inserts a new stay after a leave writes session.joined again', async () => {
  const r = await room();
  const member = await register();
  await r.join(member);
  const tab = await r.socketOf(member);
  await r.ask('room:join', {}, tab);
  await r.ask('room:leave', {}, tab);
  await r.ask('room:join', {}, tab);
  expect((await r.list()).filter(([, id]) => id === member.user.id).map(([type]) => type))
    .toEqual(['session.joined', 'session.left', 'session.joined']);
});

test('the stale job writes session.left with the last confirmed time, and session.ended', async () => {
  const r = await room();
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '2 minutes',
    last_seen_at=last_seen_at-interval '1 minute' WHERE session_id=$1`, [r.sessionId]);
  await runJob('attendance');
  await runJob('attendance');
  const events = await r.events();
  expect(events.map((e) => e.type)).toEqual(['session.started', 'session.joined', 'session.left', 'session.ended']);
  same(events[2].payload.leftAt, (await r.stays(r.owner))[0].left_at);
});

test('kick writes session.left for the removed person', async () => {
  const r = await room();
  const member = await register();
  await r.join(member);
  await api.patch(r.path + '/members/' + member.user.id).set(r.owner.auth).send({ action: 'kick' }).expect(200);
  expect((await r.list()).slice(3)).toEqual([['session.left', member.user.id]]);
});

test('closing the room writes one session.left per open stay and one session.ended', async () => {
  const r = await room();
  const member = await register();
  await r.join(member);
  await api.post(r.path + '/close').set(r.owner.auth).expect(200);
  const after = (await r.list()).slice(3);
  expect(after).toEqual(expect.arrayContaining(
    [['session.left', r.owner.user.id], ['session.left', member.user.id], ['session.ended', null]]));
  expect(after).toHaveLength(3);
  await api.post(r.path + '/close').set(r.owner.auth);
  expect(await r.list()).toHaveLength(6);
});

test('a completed focus cycle writes one event; breaks, cancels and refused commands none', async () => {
  const r = await room();
  await r.ask('room:join');
  const timer = (action: string, data = {}, socket = r.host) =>
    r.ask('pomodoro:' + action, { durationMinutes: 1.25, ...data }, socket);

  expect(await timer('pause')).toMatchObject({ ok: false });
  expect((await timer('start')).ok).toBe(true);
  expect(await timer('start')).toMatchObject({ ok: false });
  const member = await register();
  await r.join(member);
  const guest = await r.socketOf(member);
  await r.ask('room:join', {}, guest);
  expect(await timer('cancel', {}, guest)).toMatchObject({ ok: false });
  expect((await timer('cancel')).ok).toBe(true);
  expect((await timer('start', { cycleType: 'short_break' })).ok).toBe(true);
  await r.due();
  await runJob('timer');
  expect((await r.list()).map(([type]) => type)).toEqual(['session.started', 'session.joined', 'session.joined']);

  expect((await timer('start')).ok).toBe(true);
  await r.due();
  await runJob('timer');
  await runJob('timer');
  const done = (await r.events()).filter((e) => e.type === 'focus.completed');
  expect(done).toEqual([expect.objectContaining({ room_id: r.roomId, session_id: r.sessionId, user_id: null })]);
  const cycle = (await r.cycles()).find((c) => c.cycle_type === 'focus' && c.sync_status === 'completed');
  expect(Object.keys(done[0].payload).sort()).toEqual(['cycleId', 'endedAt', 'startedAt']);
  expect(done[0].payload.cycleId).toBe(cycle.id);
  same(done[0].payload.startedAt, cycle.started_at);
  same(done[0].payload.endedAt, cycle.ended_at);
});

test('a due focus cycle completed by the end of the session writes focus.completed', async () => {
  const r = await room();
  await r.ask('room:join');
  await r.ask('pomodoro:start', { durationMinutes: 1.25 });
  await r.due();
  await r.ask('room:leave');
  expect((await r.list()).map(([type]) => type).sort())
    .toEqual(['focus.completed', 'session.ended', 'session.joined', 'session.left', 'session.started']);
});

async function rejecting(sql: string, work: () => Promise<void>) {

  try {
    await db.query("CREATE FUNCTION reject_test() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'rejected'; END $$");
    await db.query(sql);
    await work();
  } finally {

    await db.query('DROP FUNCTION IF EXISTS reject_test() CASCADE');
  }
}
const rejectEvents = 'CREATE TRIGGER reject_test BEFORE INSERT ON domain_events FOR EACH ROW EXECUTE FUNCTION reject_test()';

test('when the event cannot be written, a leave, a join and a completed cycle are undone', async () => {
  const r = await room();
  await r.ask('room:join');
  const member = await register(), other = await register();
  await r.join(member);
  await r.ask('pomodoro:start', { durationMinutes: 1.25 });
  await r.due();
  const state = async () => ({
    session: (await db.query('SELECT * FROM room_sessions WHERE id=$1', [r.sessionId])).rows,
    stays: (await db.query(
      `SELECT user_id, joined_at, left_at FROM session_participants WHERE session_id=$1 ORDER BY joined_at`,
      [r.sessionId])).rows,
    cycles: await r.cycles(),
  });
  const before = await state();
  await rejecting(rejectEvents, async () => {
    await r.leave(member).expect(500);
    await api.post(r.path + '/join').set(other.auth).expect(500);
    await runJob('timer');
    expect(await state()).toEqual(before);
  });
});

test('when the change fails, there is no event', async () => {
  const r = await room();
  const member = await register();
  await r.join(member);
  // Deferred, so it fails at COMMIT, after the event was written.
  await rejecting(`CREATE CONSTRAINT TRIGGER reject_test AFTER UPDATE ON session_participants
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_test()`, async () => {
    await r.leave(member).expect(500);
  });
  expect((await r.list()).map(([type]) => type))
    .toEqual(['session.started', 'session.joined', 'session.joined']);
});

test('the events job runs every second', () => {
  expect(jobs.get('events')).toBe(1000);
});

test('one stays, one comes late, one leaves early: minutes and streak days', async () => {
  const zone = noonZone();
  const r = await room();
  await r.ask('room:join');
  const late = await register(), early = await register();
  await r.ask('pomodoro:start', { durationMinutes: 30 });
  await r.join(late);
  await r.join(early);
  const people = [r.owner, late, early];
  await db.query('UPDATE user_profiles SET timezone=$2 WHERE user_id=ANY($1)',
    [people.map((p) => p.user.id), zone]);
  const now: Date = (await db.query('SELECT clock_timestamp() AS t')).rows[0].t;
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  await db.query('UPDATE room_sessions SET started_at=$2 WHERE id=$1', [r.sessionId, ago(45)]);
  await db.query('UPDATE pomodoro_cycles SET started_at=$2, ends_at=$3 WHERE room_id=$1', [r.roomId, ago(40), ago(10)]);
  await db.query(`UPDATE pomodoro_segments SET started_at=$2 WHERE cycle_id IN
    (SELECT id FROM pomodoro_cycles WHERE room_id=$1)`, [r.roomId, ago(40)]);
  const move = (who: Account, joined: number, seen: number) => db.query(
    'UPDATE session_participants SET joined_at=$3, last_seen_at=$4 WHERE session_id=$1 AND user_id=$2',
    [r.sessionId, who.user.id, ago(joined), ago(seen)]);
  await move(r.owner, 45, 0);
  await move(late, 20, 5);
  await move(early, 42, 22);
  await runJob('timer');
  await runJob('attendance');
  await drain();

  const rows = async () => (await db.query(
    `SELECT user_id, to_char(metric_date,'YYYY-MM-DD') AS date, total_study_minutes AS study, focus_minutes AS focus,
       rooms_joined AS rooms, streak_day_hit AS streak,
       collaboration_minutes + messages_sent + contributions_made + topics_covered AS unused
     FROM user_daily_metrics WHERE user_id=ANY($1) ORDER BY total_study_minutes DESC`,
    [people.map((p) => p.user.id)])).rows;
  const date = dayIn(zone, now);
  const row = (who: Account, study: number, focus: number, streak: boolean) =>
    ({ user_id: who.user.id, date, study, focus, rooms: 1, streak, unused: 0 });
  // cycle T-40..T-10 (30 min). owner T-45..now; early T-42..T-22 (focus 18); late T-20..T-5 (focus 10 < 15)
  const expected = [row(r.owner, 45, 30, true), row(early, 20, 18, true), row(late, 15, 10, false)];
  expect(await rows()).toEqual(expected);

  await db.query('UPDATE domain_events SET processed_at=NULL WHERE room_id=$1', [r.roomId]);
  await drain();
  expect((await db.query('SELECT count(*)::int AS n FROM domain_events WHERE room_id=$1 AND processed_at IS NULL',
    [r.roomId])).rows[0].n).toBe(0);
  expect(await rows()).toEqual(expected);

  for (const [who, total, focus, streak] of [[early, 20, 18, 1], [late, 15, 10, 0]] as const) {
    const res = await api.get('/api/users/metrics').set(who.auth).expect(200);
    expect(res.body).toMatchObject({ totalMinutes: total, focusMinutes: focus, currentStreak: streak });
    expect(res.body.weeklyMinutes.at(-1)).toEqual({ date, minutes: total });
  }
});

test('a dropped socket writes nothing until the stale job closes the stay', async () => {
  const r = await room();
  await r.ask('room:join');
  const member = await register();
  await r.join(member);
  const tab = await r.socketOf(member);
  await r.ask('room:join', {}, tab);
  const away = waitFor(r.host, 'participant:updated');
  tab.disconnect();
  await away;
  expect((await r.list()).map(([type]) => type)).toEqual(['session.started', 'session.joined', 'session.joined']);
});
