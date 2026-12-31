import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, expectNoEvent, waitFor } from '../../helpers/socket.ts';

type Account = Awaited<ReturnType<typeof register>>;

const join = (user: Account, roomId: string) => api.post(`/api/rooms/${roomId}/join`).set(user.auth).expect(200);
async function cancelPendingJoin(user: Account, roomId: string) {
  const requestId = crypto.randomUUID();
  await api.post(`/api/rooms/${roomId}/join`).set(user.auth).send({ requestId }).expect(200);
  await api.delete(`/api/library/entries/${requestId}`).set(user.auth)
    .expect(200, { ok: true, entry: { requestId, state: 'released' } });
}
const rows = async (roomId: string, user: Account) =>
  (
    await db.query(
      `SELECT p.left_at IS NULL AS open FROM session_participants p
       JOIN room_sessions s ON s.id=p.session_id
       WHERE s.room_id=$1 AND p.user_id=$2 ORDER BY p.joined_at`,
      [roomId, user.user.id],
    )
  ).rows.map((row) => row.open);
const ask = (socket: Awaited<ReturnType<typeof connect>>, event: string, payload: object) =>
  socket.timeout(2000).emitWithAck(event, payload);

async function hosted() {
  const owner = await register();
  const room = await createRoom(owner);
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const host = await connect(owner.token);
  const ready = waitFor(host, 'room:presence');
  host.emit('room:join', ids);
  await ready;
  return { owner, host, ids };
}

test.each([
  ['BANNED', 'You are banned from this room.'],
  ['INVITE_REQUIRED', 'You need an invite to join this room.'],
  ['ROOM_FULL', 'This room is full.'],
])('room:join refuses with %s and leaves no trace', async (code, message) => {
  const { host, ids } = await hosted();
  const user = await register();
  if (code === 'BANNED') {
    await join(user, ids.roomId);
    await db.query("UPDATE room_members SET member_status='banned' WHERE room_id=$1 AND user_id=$2", [
      ids.roomId,
      user.user.id,
    ]);
  }
  if (code === 'INVITE_REQUIRED')
    await db.query("UPDATE study_rooms SET visibility='private' WHERE id=$1", [ids.roomId]);
  if (code === 'ROOM_FULL') {
    await cancelPendingJoin(user, ids.roomId);
    await join(await register(), ids.roomId);
    await db.query('UPDATE study_rooms SET max_capacity=2 WHERE id=$1', [ids.roomId]);
  }
  const guest = await connect(user.token);
  const before = await rows(ids.roomId, user);
  const seen = vi.fn();
  host.onAny(seen);
  guest.onAny(seen);
  for (const lurk of code === 'ROOM_FULL' ? [false] : [false, true]) {
    expect(await ask(guest, 'room:join', { ...ids, lurk })).toEqual({ ok: false, code, message });
    expect(await ask(guest, 'room:leave', ids)).toMatchObject({ code: 'NOT_IN_ROOM' });
  }
  expect(seen).not.toHaveBeenCalled();
  expect(await rows(ids.roomId, user)).toEqual(before);
  const excluded = expectNoEvent(guest, 'room:phase:changed');
  await ask(host, 'room:phase:set', { ...ids, phase: 'DISCUSSION' });
  await excluded;
  if (code === 'ROOM_FULL')
    expect(await ask(guest, 'room:join', { ...ids, lurk: true })).toMatchObject({ ok: true, data: { isLurker: true } });
});

test('room:join after cancelling a pending entry opens one attendance row, once', async () => {
  const { ids } = await hosted();
  const user = await register();
  await cancelPendingJoin(user, ids.roomId);
  const guest = await connect(user.token);
  expect(await ask(guest, 'room:join', ids)).toMatchObject({ ok: true });
  expect(await rows(ids.roomId, user)).toEqual([false, true]);
  expect(await ask(guest, 'room:join', ids)).toMatchObject({ ok: true });
  expect(await rows(ids.roomId, user)).toEqual([false, true]);
});

test('room:join after cancelling a pending entry gets ROOM_FULL when the place was taken', async () => {
  const { ids } = await hosted();
  await db.query('UPDATE study_rooms SET max_capacity=2 WHERE id=$1', [ids.roomId]);
  const user = await register();
  await cancelPendingJoin(user, ids.roomId);
  await join(await register(), ids.roomId);
  const guest = await connect(user.token);
  expect(await ask(guest, 'room:join', ids)).toMatchObject({ code: 'ROOM_FULL' });
  expect(await ask(guest, 'room:join', { ...ids, lurk: true })).toMatchObject({ ok: true, data: { isLurker: true } });
  expect(await rows(ids.roomId, user)).toEqual([false]);
});
