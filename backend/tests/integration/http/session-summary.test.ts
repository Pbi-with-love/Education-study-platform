import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, db, createRoom, register, iso } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';

type Account = Awaited<ReturnType<typeof register>>;
const url = (id: string) => '/api/sessions/' + id + '/summary';
const read = async (id: string, who: Account) => (await api.get(url(id)).set(who.auth).expect(200)).body.summary;
async function fixture() {
  const owner = await register();
  const room = await createRoom(owner);
  const path = '/api/rooms/' + room.id;
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  async function join(who: Account, lurk = false) {
    if (who !== owner) await api.post(path + '/join').set(who.auth).send({ silent: lurk }).expect(200);
    const socket = await connect(who.token);
    const ask = (event: string, data = {}) => socket.timeout(2500).emitWithAck(event, { ...ids, ...data });
    expect(await ask('room:join', { lurk })).toMatchObject({ ok: true });
    return ask;
  }
  return { owner, host: await join(owner), join, path, ...ids };
}

test('live pause and arrivals, private goals, ended feed link and closed summary', async () => {
  const { owner, host, join, path, roomId, sessionId } = await fixture();
  const early = await register(), late = await register();
  const leaveEarly = await join(early), arriveLate = await join(late);
  await host('goal:set', { goals: [{ text: 'mine' }, { text: 'later' }] });
  await arriveLate('goal:set', { goals: [{ text: 'private words' }] });
  const goalId = (await db.query('SELECT id FROM session_goals WHERE session_id=$1 AND body=$2', [sessionId,'mine'])).rows[0].id;
  await host('goal:toggle', { goalId, done: true });
  await db.query("UPDATE room_sessions SET started_at=clock_timestamp()-interval '1 hour' WHERE id=$1", [sessionId]);
  // 0..200 and 300..500 give 400 seconds, rounded once to 7. Early leaves at 150, late joins at 350.
  await db.query(`UPDATE session_participants p SET
    joined_at=s.started_at+CASE user_id WHEN $2 THEN interval '350s' WHEN $3 THEN interval '5s' ELSE interval '0s' END,
    last_seen_at=s.started_at+CASE WHEN user_id=$3 THEN interval '150s' ELSE interval '600s' END
    FROM room_sessions s WHERE s.id=p.session_id AND s.id=$1`, [sessionId,late.user.id,early.user.id]);
  await db.query(`WITH cycle AS (
    INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,sync_status,ends_at,ended_at)
    SELECT room_id,id,'focus',10,started_at,'cancelled',started_at+interval '700s',started_at+interval '500s'
    FROM room_sessions WHERE id=$1 RETURNING id,started_at)
    INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at)
    SELECT id,started_at+d,started_at+d+interval '200s' FROM cycle CROSS JOIN
    (VALUES (interval '0s'),(interval '300s')) offsets(d)`, [sessionId]);
  await leaveEarly('room:leave');
  const live = await read(sessionId, owner);
  expect(JSON.stringify(live)).not.toContain('private words');
  expect(live).toEqual({ questions: { total: 0, answered: 0 }, sessionId, startedAt: iso, endedAt: null, room: { id: roomId, title: 'Graphs', goalsDone: 1, goalsTotal: 3 },
    me: { studyMinutes: 10, focusMinutes: 7, goals: [{ id: goalId, text: 'mine', done: true },
      { id: expect.any(String), text: 'later', done: false }] },
    participants: [owner,early,late].map(({ user },i) => ({ userId: user.id, username: user.username,
      displayName: 'Ada', avatarUrl: user.avatarUrl, focusMinutes: [7,2,3][i] })) });
  await arriveLate('room:leave');
  await host('room:leave');
  const ended = await read(sessionId, owner);
  expect(ended).toEqual({ ...live, endedAt: iso });
  await api.post(path + '/close').set(owner.auth).expect(200);
  expect(await read(sessionId, owner)).toEqual(ended);
  await drain();
  for (const who of [owner,early,late]) {
    const row = (await api.get('/api/users/feed').set(who.auth).expect(200)).body.feed
      .find((entry: { activity_type: string }) => entry.activity_type === 'session_studied');
    expect(row.entity_id).toBe(sessionId);
    const { me } = await read(row.entity_id, who);
    expect(row.metadata).toEqual({ roomId, studyMinutes: me.studyMinutes, focusMinutes: me.focusMinutes });
  }
});

test('two stays merge once, second session stays separate', async () => {
  const { owner, host, join, sessionId } = await fixture();
  const guest = await join(await register());
  await host('room:leave');
  await host('room:join');
  await host('goal:set', { goals: [{ text: 'first' }] });
  await guest('room:leave');
  await host('room:leave');
  const first = await read(sessionId, owner);
  expect(first.participants).toHaveLength(2);
  expect(first.participants[0].userId).toBe(owner.user.id);
  expect(first.me.goals).toHaveLength(1);
  const next = (await host('room:join')).data.sessionId;
  expect(next).not.toBe(sessionId);
  expect((await read(next, owner)).me.goals).toEqual([]);
  expect(await read(sessionId, owner)).toEqual(first);
});

test('unknown, absent, viewer and HTTP-only share 404, ban 403, malformed 400, anonymous 401', async () => {
  const { owner, join, path, sessionId } = await fixture();
  const absent = await register(), viewer = await register(), http = await register(), banned = await register();
  await join(viewer, true);
  await api.post(path + '/join').set(http.auth).expect(200);
  const missing = (await api.get(url(crypto.randomUUID())).set(owner.auth).expect(404)).body;
  expect(missing.code).toBe('SESSION_NOT_FOUND');
  for (const who of [absent,viewer,http]) await api.get(url(sessionId)).set(who.auth).expect(404, missing);
  expect((await read(sessionId, owner)).participants).toHaveLength(1);
  await join(banned);
  await api.patch(path + '/members/' + banned.user.id).set(owner.auth).send({ action: 'ban' }).expect(200);
  expect((await api.get(url(sessionId)).set(banned.auth).expect(403)).body.code).toBe('BANNED');
  await api.get(url('bad')).set(owner.auth).expect(400);
  await api.get(url(sessionId)).expect(401);
});

test('read-only summary uses equal query counts for 2 and 8', async () => {
  const { owner, sessionId, roomId } = await fixture();
  async function measure(n: number) {
    const spy = vi.spyOn(pg.Client.prototype, 'query');
    try {
      expect((await read(sessionId, owner)).participants).toHaveLength(n);
      for (const [sql] of spy.mock.calls) expect(String(sql)).not.toMatch(/\b(UPDATE|DELETE|INSERT)\b/i);
      return spy.mock.calls.length;
    } finally {
      spy.mockRestore();
    }
  }
  let two = 0;
  for (let n = 2; n <= 8; n++) {
    await db.query(`INSERT INTO session_participants(session_id,user_id,joined_at,last_seen_at,room_id,seat_number)
      VALUES ($1,$2,clock_timestamp()-interval '1 minute',clock_timestamp(),$3,$4)`,
    [sessionId,(await register()).user.id,roomId,n]);
    if (n === 2) two = await measure(n);
  }
  expect(two).toBeGreaterThan(0);
  expect(await measure(8)).toBe(two);
});
