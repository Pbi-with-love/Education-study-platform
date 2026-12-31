import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';

test('primary topics round once, count sessions, omit topicless rooms and order ties by name', async () => {
  const who = await register();
  for (const [topic, seconds] of [['Zinc', 100], ['Alpha', 100], ['Math', 145], ['Math', 145], [undefined, 80]] as const) {
    const room = await createRoom(who, topic);
    await db.query(`UPDATE session_participants SET left_at=joined_at+$2*interval '1 second'
      WHERE session_id=$1`, [room.activeSessionId, seconds]);
  }
  await drain();
  const { body } = await api.get('/api/users/skill-tree').set(who.auth).expect(200);
  const skill = (name: string, totalMinutes: number, sessionsJoined: number) =>
    expect.objectContaining({ name, totalMinutes, sessionsJoined, confidenceScore: 0, proficiencyScore: 0 });
  expect(body.skills).toEqual([skill('Math',5,2), skill('Alpha',2,1), skill('Zinc',2,1)]);
  expect((await db.query(`SELECT last_studied_at=(SELECT max(left_at) FROM session_participants p
    JOIN room_sessions s ON s.id=p.session_id JOIN room_topics t ON t.room_id=s.room_id
    WHERE t.topic_id=u.topic_id AND p.user_id=u.user_id) AS correct
    FROM user_topic_progress u WHERE user_id=$1`, [who.user.id])).rows).toEqual(Array(3).fill({ correct: true }));
});

test('private session feed skips 29 seconds, rounds 30 and updates in place on return', async () => {
  const who = await register(), other = await register();
  const room = await createRoom(who, 'Privacy', { visibility: 'private', title: 'Secret workshop' });
  const feed = async (viewer: typeof who) => (await api.get('/api/users/feed').set(viewer.auth).expect(200))
    .body.feed.filter((item: { activity_type: string }) => item.activity_type === 'session_studied');
  async function measure(seconds: number) {
    await db.query(`UPDATE session_participants SET last_seen_at=joined_at+$2*interval '1 second'
      WHERE session_id=$1`, [room.activeSessionId, seconds]);
    await db.query("UPDATE domain_events SET processed_at=NULL WHERE user_id=$1 AND type='session.joined'", [who.user.id]);
    await drain();
  }
  await measure(29);
  expect(await feed(who)).toEqual([]);
  await measure(30);
  const [original] = await feed(who);
  expect(original.summary).toBe('Studied 1 min in Secret workshop');
  await db.query('UPDATE session_participants SET left_at=last_seen_at WHERE session_id=$1', [room.activeSessionId]);
  await db.query(`INSERT INTO session_participants(session_id,user_id,joined_at,last_seen_at,room_id,seat_number)
    SELECT session_id,user_id,left_at+interval '1 minute',left_at+interval '3 minutes',room_id,seat_number
    FROM session_participants WHERE session_id=$1`, [room.activeSessionId]);
  await db.query("UPDATE domain_events SET processed_at=NULL WHERE user_id=$1 AND type='session.joined'", [who.user.id]);
  await drain();
  expect(await feed(who)).toEqual([expect.objectContaining({ id: original.id, entity_type: 'session',
    summary: 'Studied 3 min in Secret workshop', metadata: { roomId: room.id, studyMinutes: 3, focusMinutes: 0 } })]);
  expect(await feed(other)).toEqual([]);
  expect((await api.get('/api/users/skill-tree').set(who.auth)).body.skills[0].sessionsJoined).toBe(1);
});
