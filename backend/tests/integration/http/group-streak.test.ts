import { expect, test } from 'vitest';
import { api, createRoom, db, error, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { noonZone } from '../../helpers/clock.ts';
import { drain } from '../../helpers/events.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';

const url = (id: string) => gurl(id, '/streak');
const streak = async (id: string, who: Account) => (await api.get(url(id)).set(who.auth).expect(200)).body.streak;
const stored = async (id: string) => (await db.query(
  "SELECT to_char(week_start,'YYYY-MM-DD') AS week FROM group_weeks WHERE group_id=$1 ORDER BY 1", [id])).rows.map(row => row.week);

// Twenty minutes of two members together, the events of it still waiting.
async function together() {
  const owner = await register(), group = await createGroup(owner);
  await db.query('UPDATE study_groups SET time_zone=$2 WHERE id=$1', [group.id, noonZone()]);
  const member = await addMember(group.id, owner);
  await db.query("UPDATE group_members SET joined_at=joined_at-interval '1 hour' WHERE group_id=$1", [group.id]);
  const { room } = (await api.post(gurl(group.id, '/room')).set(owner.auth).expect(201)).body;
  const tabs: Awaited<ReturnType<typeof connect>>[] = [];
  for (const who of [owner, member]) {
    await api.post('/api/rooms/' + room.id + '/join').set(who.auth).expect(200);
    const socket = await connect(who.token);
    expect(await socket.timeout(2500).emitWithAck('room:join', { roomId: room.id })).toMatchObject({ ok: true });
    tabs.push(socket);
  }
  await db.query(`UPDATE session_participants p SET joined_at=p.joined_at-interval '20 minutes'
    FROM room_sessions s WHERE s.id=p.session_id AND s.room_id=$1`, [room.id]);
  const sessionId = (await db.query('SELECT id FROM room_sessions WHERE room_id=$1', [room.id])).rows[0].id;
  const leave = () => tabs[1].timeout(2500).emitWithAck('room:leave', { roomId: room.id, sessionId });
  return { owner, member, group, roomId: room.id as string, sessionId, leave };
}

test('leaving counts the week; handling events again changes nothing; it is never taken away', async () => {
  const { owner, member, group, leave } = await together();
  expect(await streak(group.id, owner)).toEqual({ weeks: 0, thisWeek: false, timeZone: noonZone() });
  await leave();
  await drain();
  expect(await streak(group.id, member)).toEqual({ weeks: 1, thisWeek: true, timeZone: noonZone() });
  const weeks = await stored(group.id);
  await db.query("UPDATE domain_events SET processed_at=NULL WHERE type='session.left' AND user_id=$1", [member.user.id]);
  await drain();
  expect(await stored(group.id)).toEqual(weeks);
  await api.delete('/api/users/me').set(member.auth).send({ password: 'password' }).expect(200);
  await drain();
  expect(await streak(group.id, owner)).toMatchObject({ weeks: 1, thisWeek: true });
});

test('a completed focus timer counts the week while both are still inside', async () => {
  const { owner, group, roomId, sessionId } = await together();
  await db.query("INSERT INTO domain_events(type,room_id,session_id,payload) VALUES('focus.completed',$1,$2,$3)",
    [roomId, sessionId, { cycleId: crypto.randomUUID(), startedAt: new Date(), endedAt: new Date() }]);
  await drain();
  expect(await streak(group.id, owner)).toMatchObject({ weeks: 1, thisWeek: true });
});

test('someone who left the group before the event is handled does not count', async () => {
  const { owner, member, group, leave } = await together();
  await leave();
  await api.post(gurl(group.id, '/leave')).set(member.auth).expect(200);
  await drain();
  expect(await stored(group.id)).toEqual([]);
  expect(await streak(group.id, owner)).toMatchObject({ weeks: 0, thisWeek: false });
});

test('last week holds until this one ends', async () => {
  const owner = await register(), group = await createGroup(owner);
  await db.query(`INSERT INTO group_weeks(group_id,week_start)
    SELECT id,(date_trunc('week',clock_timestamp() AT TIME ZONE time_zone)-d*interval '1 day')::date
    FROM study_groups, unnest(ARRAY[7,14]) d WHERE id=$1`, [group.id]);
  expect(await streak(group.id, owner)).toMatchObject({ weeks: 2, thisWeek: false });
});

test('a room without a group writes nothing, and a stranger finds no group', async () => {
  const owner = await register(), other = await register(), group = await createGroup(owner);
  const room = await createRoom(owner);
  await api.post('/api/rooms/' + room.id + '/join').set(other.auth).expect(200);
  await db.query(`UPDATE session_participants SET joined_at=clock_timestamp()-interval '20 minutes',
    last_seen_at=clock_timestamp() WHERE session_id=$1`, [room.activeSessionId]);
  await api.post('/api/rooms/' + room.id + '/leave').set(owner.auth).send({ sessionId: room.activeSessionId }).expect(200);
  const before = (await db.query('SELECT count(*) FROM group_weeks')).rows[0].count;
  await drain();
  expect((await db.query('SELECT count(*) FROM group_weeks')).rows[0].count).toBe(before);
  await api.get(url(group.id)).set(other.auth).expect(404, error('Group not found.', 'GROUP_NOT_FOUND'));
});
