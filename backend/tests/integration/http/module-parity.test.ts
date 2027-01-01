import { test, expect, vi } from 'vitest';
import pg from 'pg';
import { api, register, createRoom, createAndVacate, vacate, db } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { client, connect, waitFor } from '../../helpers/socket.ts';
const rooms = '/api/rooms';
test('busy rooms outrank newest rooms, history keeps eight', async () => {
  await db.query("UPDATE study_rooms SET visibility='private'");
  const host = await register(),
    otherHost = await register(),
    guest = await register();
  const list: {id:string,activeSessionId:string}[] = [];
  for (let i = 0; i < 14; i++) list.push(await createAndVacate(i === 1 ? otherHost : host));
  await db.query('UPDATE session_participants SET left_at=now() WHERE session_id=ANY($1)', [
    list.slice(2).map((r) => r.activeSessionId),
  ]);
  await db.query('UPDATE room_sessions SET ended_at=now() WHERE id=$1', [list[12].activeSessionId]);
  for (const room of list.slice(0, 9)) {
    await api
      .post(rooms + '/' + room.id + '/join')
      .set(guest.auth)
      .expect(200);
    await vacate(guest); // one live seat per account (091)
  }
  await db.query('UPDATE session_participants SET left_at=now() WHERE user_id=$1 AND session_id<>$2', [
    guest.user.id,
    list[0].activeSessionId,
  ]);
  for (const [user, room] of [[host, list[0]], [guest, list[0]], [otherHost, list[1]]] as const) {
    const socket = await connect(user.token);
    expect(await socket.timeout(5000).emitWithAck('room:join', {
      roomId: room.id, sessionId: room.activeSessionId,
    })).toMatchObject({ ok: true });
  }
  const { body } = await api.get(rooms).set(guest.auth).expect(200);
  expect(body.publicRooms).toEqual(
    [0, 1, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4].map((i) =>
      expect.objectContaining({
        id: list[i].id,
        participantCount: Math.max(2 - i, 0),
        activeSessionId: i === 12 ? null : list[i].activeSessionId,
        hostName: 'Ada',
      }),
    ),
  );
  expect(body.history.map((r: { id: string }) => r.id)).toEqual(
    list
      .slice(1, 9)
      .reverse()
      .map((r) => r.id),
  );
});
test('recent messages and ranked feed hydrate senders in order', async () => {
  const host = await register(),
    guest = await register(),
    room = await createRoom(host);
  await db.query("UPDATE user_profiles SET display_name='Bob' WHERE user_id=$1", [guest.user.id]);
  await db.query(
    `INSERT INTO room_messages(room_id,session_id,sender_user_id,body,created_at)
SELECT $1,$2,CASE WHEN n=50 THEN NULL WHEN n%2=0 THEN $3::uuid ELSE $4::uuid END,n::text,now()+n*interval '1 minute' FROM generate_series(0,50)n`,
    [room.id, room.activeSessionId, host.user.id, guest.user.id],
  );
  await db.query(
    `INSERT INTO message_reactions SELECT id,$2,'like',now() FROM room_messages WHERE room_id=$1 AND body::int<12`,
    [room.id, host.user.id],
  );
  await db.query(
    "INSERT INTO message_reactions SELECT id,$2,'like',now() FROM room_messages WHERE room_id=$1 AND body='0'",
    [room.id, guest.user.id],
  );
  const { body } = await api
    .post(rooms + '/' + room.id + '/join')
    .set(guest.auth)
    .expect(200);
  expect(body.messages).toEqual(
    Array.from({ length: 50 }, (_, i) =>
      expect.objectContaining({
        body: String(i + 1),
        senderName: i === 49 ? 'Deleted user' : i % 2 ? 'Ada' : 'Bob',
        senderAvatarUrl:
          i === 49
            ? null
            : i % 2
              ? host.user.avatarUrl
              : guest.user.avatarUrl,
      }),
    ),
  );
  const feed = await api
    .get(rooms + '/knowledge-feed')
    .set(host.auth)
    .expect(200);
  expect(feed.body.feed.map((r: { body: string }) => r.body)).toEqual([
    '0',
    '11',
    '10',
    '9',
    '8',
    '7',
    '6',
    '5',
    '4',
    '3',
  ]);
  await drain();
  expect((await api.get('/api/users/profile').set(guest.auth)).body.stats).toEqual({
    roomsJoined: 1,
    messagesSent: 25,
    achievementCount: 1,
  });
});
test('two and eight rows use equal query counts', async () => {
  await db.query(
    "UPDATE room_messages SET deleted_at=now(); UPDATE study_rooms SET visibility='private'",
  );
  const host = await register();
  let roomId = '';
  async function measure(n: number) {
    const counts = [];
    for (const [path, key] of [
      [rooms, 'publicRooms'],
      [rooms + '/' + roomId + '/join', 'messages'],
      [rooms + '/knowledge-feed', 'feed'],
      ['/api/users/feed', 'feed'],
      ['/api/users/skill-tree', 'skills'],
    ]) {
      const spy = vi.spyOn(pg.Client.prototype, 'query');
      try {
        const { body } = await (key === 'messages' ? api.post(path) : api.get(path))
          .set(host.auth)
          .expect(200);
        counts.push(spy.mock.calls.length);
        expect(spy.mock.calls.length).toBeGreaterThan(0);
        expect(body[key]).toHaveLength(n);
        if (key === 'skills')
          expect(body.skills.map((s: { name: string }) => s.name)).toEqual(
            Array.from({ length: n }, (_, i) => 'Parity' + (n - i)),
          );
        if (path === '/api/users/feed')
          expect(body.feed).toContainEqual(
            expect.objectContaining({ actor_name: null, actor_avatar: null }),
          );
      } finally {
        spy.mockRestore();
      }
    }
    return counts;
  }
  let first: number[] = [];
  for (let i = 1; i <= 8; i++) {
    await vacate(host); // the measured join took a chair (091)
    const room = await createAndVacate(host, 'Parity' + i);
    roomId ||= room.id;
    await db.query(
      `WITH m AS (
         INSERT INTO room_messages(room_id,sender_user_id,message_type,body) VALUES($1,$2,'text','test') RETURNING id
       ) INSERT INTO message_reactions(message_id,user_id,reaction_code) SELECT id,$2,'🔥' FROM m`,
      [roomId, host.user.id],
    );
    await db.query(
      "INSERT INTO activity_feed(user_id,actor_user_id,activity_type,entity_type,summary) VALUES($1,$2,'join','room','Joined')",
      [host.user.id, i === 1 ? null : host.user.id],
    );
    await db.query(
      'INSERT INTO user_topic_progress(user_id,topic_id,total_minutes) SELECT $1,id,$2 FROM topics WHERE slug=$3',
      [host.user.id, i, 'parity' + i],
    );
    if (i === 2) first = await measure(i);
  }
  expect(await measure(8)).toEqual(first);
});
test('attendance errors roll back creation, admission and closure', async () => {
  const host = await register(),
    guest = await register(),
    creator = await register(),
    room = await createRoom(host);
  try {
    await db.query(`CREATE FUNCTION reject_attendance() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'blocked'; END $$;
CREATE TRIGGER reject_attendance BEFORE INSERT OR UPDATE ON session_participants FOR EACH ROW EXECUTE FUNCTION reject_attendance()`);
    await api.post(rooms).set(creator.auth).send({ title: 'Rollback' }).expect(500);
    await api
      .post(rooms + '/' + room.id + '/join')
      .set(guest.auth)
      .expect(500);
    await api
      .post(rooms + '/' + room.id + '/close')
      .set(host.auth)
      .expect(500);
    expect(
      (await db.query('SELECT status FROM study_rooms WHERE host_user_id IN ($1,$2)', [host.user.id, creator.user.id])).rows,
    ).toEqual([{ status: 'active' }]);
    expect(
      (
        await db.query('SELECT user_id FROM room_members WHERE user_id IN ($1,$2,$3)', [
          host.user.id,
          guest.user.id,
          creator.user.id,
        ])
      ).rows,
    ).toEqual([{ user_id: host.user.id }]);
    expect(
      (await db.query('SELECT ended_at FROM room_sessions WHERE room_id=$1', [room.id])).rows,
    ).toEqual([{ ended_at: null }]);
  } finally {
    await db.query('DROP FUNCTION IF EXISTS reject_attendance() CASCADE');
  }
});
test('malformed JSON and suspended account transport rules', async () => {
  const host = await register();
  expect((await api.post(rooms).set(host.auth).type('json').send('{').expect(400)).body).toEqual({
    ok: false,
    code: 'INVALID_INPUT',
    message: 'Invalid request body.',
  });
  await db.query("UPDATE users SET status='suspended' WHERE id=$1", [host.user.id]);
  expect((await api.get(rooms).set(host.auth).expect(403)).body).toMatchObject({code:'SUSPENDED',until:null});
  expect(await waitFor(client(host.token),'connect_error')).toMatchObject({data:{code:'SUSPENDED',until:null}});
});
