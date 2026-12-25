import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, test } from 'vitest';
import { api, db, error, register } from '../../helpers/fixtures.ts';
import { databaseUrl, redisUrl } from '../../helpers/env.ts';
import { runJob } from '../../helpers/boot.ts';
import { connect } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';

const week = async (id: string, who: Account) => (await api.get(gurl(id, '/week')).set(who.auth).expect(200)).body.week;
const goal = (id: string, who: Account, minutes: unknown) => api.put(gurl(id, '/weekly-goal')).set(who.auth).send({ minutes });
const rows = async (id: string) => (await db.query(
  'SELECT cycle_id,seconds,started_at,ended_at FROM group_focus WHERE group_id=$1 ORDER BY ended_at', [id])).rows;

/** A group with its room open, the owner and one member inside for an hour. */
async function scene() {
  const owner = await register(), group = await createGroup(owner);
  const member = await addMember(group.id, owner);
  await db.query("UPDATE group_members SET joined_at=joined_at-interval '2 hours' WHERE group_id=$1", [group.id]);
  const { room } = (await api.post(gurl(group.id, '/room')).set(owner.auth).expect(201)).body;
  const tabs: Awaited<ReturnType<typeof connect>>[] = [];
  for (const who of [owner, member]) {
    await api.post('/api/rooms/' + room.id + '/join').set(who.auth).expect(200);
    const socket = await connect(who.token);
    expect(await socket.timeout(2500).emitWithAck('room:join', { roomId: room.id })).toMatchObject({ ok: true });
    tabs.push(socket);
  }
  await db.query(`UPDATE session_participants p SET joined_at=p.joined_at-interval '1 hour'
    FROM room_sessions s WHERE s.id=p.session_id AND s.room_id=$1`, [room.id]);
  const sessionId = (await db.query('SELECT id FROM room_sessions WHERE room_id=$1', [room.id])).rows[0].id;
  const ids = { roomId: room.id as string, sessionId: sessionId as string };

  /** Starts a timer, lets the minutes pass in the database, then ends it. */
  async function timer(minutes: number, cycleType = 'focus', end: 'complete' | 'cancel' = 'complete') {
    const synced = new Promise(resolve => tabs[0].once('pomodoro:sync', resolve));
    tabs[0].emit('pomodoro:start', { ...ids, cycleType, durationMinutes: minutes });
    await synced;
    const past = [ids.roomId, minutes];
    await db.query(`UPDATE pomodoro_segments SET started_at=started_at-$2*interval '1 minute'
      WHERE ended_at IS NULL AND cycle_id IN (SELECT id FROM pomodoro_cycles WHERE room_id=$1)`, past);
    await db.query(`UPDATE pomodoro_cycles SET started_at=started_at-$2*interval '1 minute',
      ends_at=ends_at-$2*interval '1 minute'+$3*interval '1 minute' WHERE room_id=$1 AND sync_status='running'`,
      [...past, end === 'cancel' ? 10 : 0]);
    if (end === 'cancel') {
      const ended = new Promise(resolve => tabs[0].once('pomodoro:ended', resolve));
      tabs[0].emit('pomodoro:cancel', ids);
      await ended;
    } else await runJob('timer');
    await drain();
  }
  return { owner, member, group, ids, timer, tabs };
}

test('a completed focus timer adds its exact minutes; breaks and cancelled timers add nothing', async () => {
  const { owner, member, group, timer } = await scene();
  expect(await week(group.id, owner)).toMatchObject({ minutes: 0, goalMinutes: null });
  await timer(25);
  expect((await week(group.id, member)).minutes).toBe(25);
  await timer(5, 'short_break');
  await timer(25, 'focus', 'cancel');
  expect((await week(group.id, member)).minutes).toBe(25);
  expect((await rows(group.id)).map(row => row.seconds)).toEqual([1500]);
});

test('handling the event again changes nothing; leaving, removal, deletion and rebuild keep the total', async () => {
  const { owner, member, group, timer } = await scene();
  const other = await addMember(group.id, owner);
  await timer(25);
  const stored = await rows(group.id);
  const again = async () => {
    await db.query("UPDATE domain_events SET processed_at=NULL WHERE type='focus.completed'");
    await drain();
    expect(await rows(group.id)).toEqual(stored);
    expect((await week(group.id, owner)).minutes).toBe(25);
  };
  await again();
  await api.post(gurl(group.id, '/leave')).set(other.auth).expect(200);
  await again();
  await api.delete(gurl(group.id, '/members/' + member.user.id)).set(owner.auth).expect(200);
  await again();
  await api.delete('/api/users/me').set(member.auth).send({ password: 'password' }).expect(200);
  await again();
  await promisify(execFile)('npm', ['run', 'progress:rebuild'], {
    env: { ...process.env, DATABASE_URL: databaseUrl, REDIS_URL: redisUrl, JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'b' },
  });
  expect(await rows(group.id)).toEqual(stored);
}, 30_000);

test('a room without a group stores nothing', async () => {
  const owner = await register();
  const room = (await api.post('/api/rooms').set(owner.auth).send({ title: 'Graphs' }).expect(201)).body.room;
  const before = (await db.query('SELECT count(*) FROM group_focus')).rows[0].count;
  await db.query("INSERT INTO domain_events(type,room_id,session_id,payload) VALUES('focus.completed',$1,$2,$3)",
    [room.id, room.activeSessionId, { cycleId: crypto.randomUUID(), startedAt: new Date(), endedAt: new Date() }]);
  await drain();
  expect((await db.query('SELECT count(*) FROM group_focus')).rows[0].count).toBe(before);
});

/** Stores a focus of `seconds` that ended at that local time of the group's running week. */
async function focusAt(id: string, fromMonday: string, seconds: number) {
  await db.query(`INSERT INTO group_focus(cycle_id,group_id,started_at,ended_at,seconds)
    SELECT gen_random_uuid(),id,t,t,$3 FROM (SELECT id,
      (date_trunc('week',clock_timestamp() AT TIME ZONE time_zone)+$2::interval) AT TIME ZONE time_zone AS t
      FROM study_groups WHERE id=$1) g`, [id, fromMonday, seconds]);
}

test.each(['Asia/Ho_Chi_Minh', 'America/New_York'])('the week runs from Monday to Monday in %s', async zone => {
  const owner = await register(), group = await createGroup(owner);
  await db.query('UPDATE study_groups SET time_zone=$2 WHERE id=$1', [group.id, zone]);
  await focusAt(group.id, '-1 second', 6000);   // Sunday night of last week
  await focusAt(group.id, '0 seconds', 600);    // ends on last week's end: this week
  await focusAt(group.id, '6 days 23:59:59', 300);
  await focusAt(group.id, '7 days', 6000);      // ends on this week's end: next week
  const shown = await week(group.id, owner);
  expect(shown).toMatchObject({ minutes: 15, timeZone: zone });
  const local = (at: string) => new Intl.DateTimeFormat('en-US',
    { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at));
  expect(local(shown.startsAt)).toBe('Mon 00:00');
  expect(local(shown.endsAt)).toBe('Mon 00:00');
  const length = (Date.parse(shown.endsAt) - Date.parse(shown.startsAt)) / 3_600_000;
  expect([167, 168, 169]).toContain(length);
});

test('a week with a clock change ends at local midnight', async () => {
  // The repository takes the moment, so the week of 8 March 2026 can be asked for.
  const { createGroupRepository } = await import('../../../src/modules/groups/repositories/repository.ts');
  const owner = await register(), group = await createGroup(owner);
  await db.query("UPDATE study_groups SET time_zone='America/New_York' WHERE id=$1", [group.id]);
  const { rows: [bounds] } = await createGroupRepository(db).weekOf(group.id, new Date('2026-03-04T12:00:00Z'));
  expect([bounds.startsAt.toISOString(), bounds.endsAt.toISOString()])
    .toEqual(['2026-03-02T05:00:00.000Z', '2026-03-09T04:00:00.000Z']);
});

test('the goal: owner only, limits, null, and it stays for the next week', async () => {
  const owner = await register(), group = await createGroup(owner);
  const mod = await addMember(group.id, owner, 'moderator'), member = await addMember(group.id, owner);
  const stranger = await register();
  for (const minutes of [29, 2401, 30.5, '60', undefined])
    await goal(group.id, owner, minutes).expect(400);
  for (const minutes of [30, 2400])
    expect((await goal(group.id, owner, minutes).expect(200)).body.week.goalMinutes).toBe(minutes);
  for (const who of [mod, member])
    await goal(group.id, who, 60).expect(403, error('Only the owner can do this.', 'NOT_OWNER'));
  const missing = error('Group not found.', 'GROUP_NOT_FOUND');
  await goal(group.id, stranger, 60).expect(404, missing);
  await api.get(gurl(group.id, '/week')).set(stranger.auth).expect(404, missing);
  for (const who of [mod, member]) expect((await week(group.id, who)).goalMinutes).toBe(2400);
  // Time passes: a focus of last week, and the goal is still there with 0 minutes.
  await focusAt(group.id, '-2 days', 600);
  expect(await week(group.id, owner)).toMatchObject({ minutes: 0, goalMinutes: 2400 });
  expect((await goal(group.id, owner, null).expect(200)).body.week.goalMinutes).toBeNull();
});
