import { expect, test } from 'vitest';
import { api, createRoom, db, error, register } from '../../helpers/fixtures.ts';

test('joining an archived room leaves sessions, members and participants unchanged', async () => {
  const host = await register();
  const guest = await register();
  const { id } = await createRoom(host);
  await api.post(`/api/rooms/${id}/close`).set(host.auth).expect(200);
  const snapshot = async () => (await db.query(
    `SELECT
       (SELECT jsonb_agg(s) FROM room_sessions s WHERE room_id=$1) AS sessions,
       (SELECT jsonb_agg(m) FROM room_members m WHERE room_id=$1) AS members,
       (SELECT jsonb_agg(p) FROM session_participants p
        WHERE session_id IN (SELECT id FROM room_sessions WHERE room_id=$1)) AS participants`,
    [id],
  )).rows[0];
  const before = await snapshot();
  await api.post(`/api/rooms/${id}/join`).set(guest.auth).expect(409, error('This room is closed.'));
  expect(await snapshot()).toEqual(before);
});

test('paused rooms reject joins', async () => {
  const host = await register();
  const { id } = await createRoom(host);
  await db.query("UPDATE study_rooms SET status='paused' WHERE id=$1", [id]);
  await api.post(`/api/rooms/${id}/join`).set(host.auth).expect(409, error('This room is closed.'));
});

test('unknown rooms return 404 and active rooms keep the current session', async () => {
  const room = await createRoom(await register());
  const guest = await register();
  const join = (id: string) => api.post(`/api/rooms/${id}/join`).set(guest.auth);
  await join(crypto.randomUUID()).expect(404, error('Room not found.'));
  expect((await join(room.id).expect(200)).body).toEqual({
    ok: true,
    room: { ...room, participantCount: 0 },
    sessionId: room.activeSessionId,
    unlockedAchievement: null,
    messages: [],
    entry: { state: 'pending', roomId: room.id, sessionId: room.activeSessionId, seatId: 's02', seatRevision: expect.any(Number) },
  });
});
