import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { runJob } from '../../helpers/boot.ts';
import { connect } from '../../helpers/socket.ts';

const first = { code: 'first_room', name: 'First Step', description: 'Joined your first study room', rarity: 'common' };
const codes = async (id: string) => (await db.query(
  'SELECT code FROM user_achievements u JOIN achievements a ON a.id=u.achievement_id WHERE user_id=$1 ORDER BY code',
  [id])).rows.map(r => r.code);

test('first join notifies both tabs only and replay awards and sends nothing', async () => {
  await db.query('UPDATE domain_events SET processed_at=clock_timestamp() WHERE processed_at IS NULL');
  const host = await register(), member = await register();
  const room = await createRoom(host);
  await drain();
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const tabs = await Promise.all([member, member, host].map(who => connect(who.token)));
  const received = tabs.map(socket => {
    const list: unknown[] = [];
    socket.on('achievement:unlocked', value => list.push(value));
    return list;
  });
  const result = await api.post('/api/rooms/' + room.id + '/join').set(member.auth).expect(200);
  expect(result.body.unlockedAchievement).toBeNull();
  expect(await codes(member.user.id)).toEqual([]);
  await tabs[0].timeout(5000).emitWithAck('room:join', ids);
  await drain();
  await db.query("UPDATE domain_events SET processed_at=NULL WHERE user_id=$1 AND type='session.joined'", [member.user.id]);
  await drain();
  // Each ack is a barrier for notifications already sent to that socket.
  await Promise.all(tabs.map(tab => tab.timeout(5000).emitWithAck('room:join', ids)));
  expect(received).toEqual([[first], [first], []]);
  expect(await codes(member.user.id)).toEqual(['first_room']);
  expect((await db.query("SELECT payload FROM domain_events WHERE user_id=$1 AND type='achievement.unlocked'",
    [member.user.id])).rows).toEqual([{ payload: first }]);
});

test('six existing rooms catch up both milestones on next join', async () => {
  const who = await register();
  for (let i = 0; i < 6; i++) {
    const requestId = crypto.randomUUID();
    await createRoom(who, undefined, { requestId });
    await api.delete('/api/library/entries/' + requestId).set(who.auth).expect(200);
  }
  await db.query('UPDATE domain_events SET processed_at=clock_timestamp() WHERE user_id=$1', [who.user.id]);
  const room = await createRoom(await register());
  await api.post('/api/rooms/' + room.id + '/join').set(who.auth).expect(200);
  await drain();
  expect(await codes(who.user.id)).toEqual(['first_room','five_rooms']);
});

test('award failure preserves HTTP and socket stays and retries', async () => {
  const room = await createRoom(await register());
  const who = await register();
  await drain();
  const path = '/api/rooms/' + room.id;
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const socket = await connect(who.token);
  await db.query(`CREATE FUNCTION reject_award() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'award unavailable'; END $$;
    CREATE TRIGGER reject_award BEFORE INSERT ON user_achievements FOR EACH ROW EXECUTE FUNCTION reject_award()`);
  try {
    const requestId = crypto.randomUUID();
    await api.post(path + '/join').set(who.auth).send({ requestId }).expect(200);
    await api.delete('/api/library/entries/' + requestId).set(who.auth).expect(200);
    expect(await socket.timeout(5000).emitWithAck('room:join', ids)).toMatchObject({ ok: true });
    await runJob('events');
    expect((await db.query('SELECT left_at FROM session_participants WHERE user_id=$1 ORDER BY joined_at',
      [who.user.id])).rows).toEqual([{ left_at: expect.any(Date) }, { left_at: null }]);
    expect((await db.query("SELECT attempts FROM domain_events WHERE user_id=$1 AND type='session.joined'",
      [who.user.id])).rows).toEqual([{ attempts: 1 }, { attempts: 1 }]);
    expect(await codes(who.user.id)).toEqual([]);
  } finally {
    await db.query('DROP FUNCTION reject_award() CASCADE');
  }
  await runJob('events');
  expect(await codes(who.user.id)).toEqual(['first_room']);
});
