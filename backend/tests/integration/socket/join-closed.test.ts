import { errors } from '../../helpers/boot.ts';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register, vacate } from '../../helpers/fixtures.ts';
import { connect, expectNoEvent, waitFor } from '../../helpers/socket.ts';

async function roomAndGuest() {
  const account = await register();
  const room = await createRoom(account);
  const member = await register();
  await api.post('/api/rooms/' + room.id + '/join').set(member.auth).expect(200);
  const guest = await connect(member.token);
  return { account, member, guest, ids: { roomId: room.id, sessionId: room.activeSessionId } };
}

test.each([false, true])('archived room silently rejects join (lurk=%s)', async (lurk) => {
  const { account, guest, ids } = await roomAndGuest();
  await api.post(`/api/rooms/${ids.roomId}/close`).set(account.auth).expect(200);
  const silent = expectNoEvent(guest, 'room:joined');
  guest.emit('room:join', { ...ids, lurk });
  await silent;
  expect(guest.connected).toBe(true);
});

test.each([false, true])('active room accepts join (lurk=%s)', async (lurk) => {
  const { member, guest, ids } = await roomAndGuest();
  if (lurk) await vacate(member); // Watch and a held chair exclude each other (091)
  const joined = waitFor(guest, 'room:joined');
  guest.emit('room:join', { ...ids, lurk });
  expect(await joined).toEqual({
    ...ids,
    participants: [],
    selfSocketId: guest.id,
    phase: 'PROBLEM',
    pomodoroState: null,
    isLurker: lurk,
  });
});

test('paused room keeps rejected sockets out of broadcasts and presence', async () => {
  const { account, guest, ids } = await roomAndGuest();
  const host = await connect(account.token);
  const ready = waitFor(host, 'room:presence');
  host.emit('room:join', ids);
  await ready;
  await db.query("UPDATE study_rooms SET status='paused' WHERE id=$1", [ids.roomId]);
  const silent = Promise.all([
    expectNoEvent(host, 'room:user-joined'),
    expectNoEvent(host, 'room:presence'),
    expectNoEvent(guest, 'room:joined'),
  ]);
  guest.emit('room:join', ids);
  await silent;
  const excluded = expectNoEvent(guest, 'room:phase:changed');
  const changed = waitFor(host, 'room:phase:changed');
  host.emit('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  await Promise.all([changed, excluded]);
});

test('invalid room lookup refuses without logging and emits nothing', async () => {
  const guest = await connect((await register()).token);
  const log = errors();
  const received = vi.fn();
  guest.onAny(received);
  expect(await guest.timeout(2000).emitWithAck('room:join', {
    roomId: 'invalid', sessionId: crypto.randomUUID(),
  })).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  expect(log()).toHaveLength(0);
  expect(received).not.toHaveBeenCalled();
});

test('disconnect during room lookup prevents a late participant', async () => {
  const { account, guest, ids } = await roomAndGuest();
  const host = await connect(account.token);
  const ready = waitFor(host, 'room:presence');
  host.emit('room:join', ids);
  await ready;
  const client = await db.connect();
  const joined = vi.fn();
  host.on('room:user-joined', joined);
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE study_rooms IN ACCESS EXCLUSIVE MODE');
    guest.emit('room:join', ids);
    await vi.waitFor(async () => {
      const locks = await client.query(
        "SELECT 1 FROM pg_locks WHERE relation='study_rooms'::regclass AND NOT granted",
      );
      expect(locks.rowCount).toBeGreaterThan(0);
    });
    guest.disconnect();
    await expectNoEvent(host, 'room:user-left');
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  await expectNoEvent(host, 'room:presence');
  expect(joined).not.toHaveBeenCalled();
});
