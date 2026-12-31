import { test, expect } from 'vitest';
import { api, register, error, str, db, iso, createRoom, message } from '../../helpers/fixtures.ts';
test('room lifecycle, history and knowledge feed', async () => {
  await db.query("UPDATE study_rooms SET visibility='private'");
  const host = await register(),
    guest = await register();
  const path = '/api/rooms';
  const room = await createRoom(host, 'Trees');
  const { id, activeSessionId: sessionId } = room;
  expect(room).toEqual({
    id: str,
    title: 'Graphs',
    slug: expect.stringMatching(/^graphs-/),
    description: null,
    roomType: 'focus',
    difficultyLevel: 'intermediate',
    visibility: 'public',
    status: 'active',
    hostUserId: host.user.id,
    hostName: 'Ada',
    topic: 'Trees',
    participantCount: 1, state: 'open',
    coverImageUrl: null,
    maxCapacity: 10,
    activeSessionId: str,
    createdAt: iso,
  });
  const lobby = async () => (await api.get(path).set(host.auth).expect(200)).body;
  const { publicRooms, history, ok } = await lobby();
  expect(ok).toBe(true);
  expect(publicRooms).toContainEqual({ ...room, participantCount: 0 });
  expect(history).toEqual([{ ...room, participantCount: 0, joinedAt: iso, lastJoinedAt: iso }]);
  const messageId = await message(id, sessionId);
  await db.query("INSERT INTO message_reactions(message_id,user_id,reaction_code) VALUES($1,$2,'🔥')", [
    messageId, host.user.id,
  ]);
  const action = (verb: string, auth = guest.auth, roomId = id) =>
    api.post(path + '/' + roomId + '/' + verb).set(auth);
  const join = await action('join').expect(200);
  expect(join.body).toEqual({
    ok: true,
    room: { ...room, participantCount: 0 },
    sessionId,
    unlockedAchievement: null,
    entry: { state: 'pending', roomId: id, sessionId, seatId: 's02', seatRevision: expect.any(Number) },
    messages: [
      {
        id: messageId,
        body: 'hello',
        messageType: 'text',
        createdAt: iso,
        senderUserId: null,
        senderName: 'Deleted user',
        questionId: null, mentions: [], senderAvatarUrl: null,
      },
    ],
  });
  const feed = await api
    .get(path + '/knowledge-feed')
    .set(host.auth)
    .expect(200);
  expect(feed.body).toEqual({
    ok: true,
    feed: expect.arrayContaining([
      {
        id: messageId,
        body: 'hello',
        createdAt: iso,
        messageType: 'text',
        roomId: id,
        roomTitle: 'Graphs',
        senderName: 'Deleted user',
        reactionCount: 1,
      },
    ]),
  });
  await action('leave').send({ sessionId }).expect(200, { ok: true, message: 'Left room successfully.' });
  await api.post(path).set(host.auth).send({}).expect(400, error('Room title is required.'));
  for (const verb of ['join', 'close'])
    await action(verb, host.auth, crypto.randomUUID()).expect(404, error('Room not found.'));
  await action('close').expect(403, error('Only the room creator can close this room.'));
  await action('close', host.auth).expect(200, {
    ok: true,
    roomId: id,
    message: 'Room closed successfully.',
  });
  expect((await lobby()).publicRooms).not.toContainEqual(expect.objectContaining({ id }));
  expect(
    (
      await db.query('SELECT * FROM session_participants WHERE session_id=$1 AND left_at IS NULL', [
        sessionId,
      ])
    ).rows,
  ).toEqual([]);
  await action('join').expect(409, error('This room is closed.'));
});
