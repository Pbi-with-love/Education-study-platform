import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { runJob } from '../../helpers/boot.ts';

async function fixture() {
  const guest = await register();
  const a = await createRoom(await register());
  const b = await createRoom(await register());
  const tab = await connect(guest.token);
  const path = (roomId: string) => '/api/rooms/' + roomId;
  const join = (roomId: string, silent = false, requestId?: string) => api.post(path(roomId) + '/join').set(guest.auth).send({ silent, requestId });
  const enter = (roomId: string, lurk = false, client = tab) =>
    client.timeout(5000).emitWithAck('room:join', { roomId, lurk });
  return { guest, a, b, tab, path, join, enter };
}

test('pending HTTP seat excludes Watch in another room over HTTP and sockets until explicit leave', async () => {
  const { guest, a, b, path, join, enter } = await fixture();
  const requestId = crypto.randomUUID();
  await join(a.id, false, requestId).expect(200);
  expect((await join(a.id, true).expect(409)).body.code).toBe('INVALID_STATE');
  expect((await join(b.id, true).expect(409)).body.code).toBe('INVALID_STATE');
  expect(await enter(b.id, true)).toMatchObject({ code: 'INVALID_STATE' });
  await api.get(path(b.id) + '/preview').set(guest.auth).expect(200);
  await api.post(path(a.id) + '/leave').set(guest.auth).send({ sessionId: a.activeSessionId }).expect(200);
  expect((await join(b.id, true).expect(409)).body.code).toBe('INVALID_STATE');
  await api.delete('/api/library/entries/' + requestId).set(guest.auth)
    .expect(200, { ok: true, entry: { requestId, state: 'released' } });
  await join(b.id, true).expect(200);
  expect(await enter(b.id, true)).toMatchObject({ ok: true, data: { isLurker: true } });
  expect((await db.query('SELECT 1 FROM session_participants WHERE session_id=$1 AND user_id=$2',
    [b.activeSessionId, guest.user.id])).rowCount).toBe(0);
});

test('pending seat confirms in the same room and sibling seats retain the role until last leave', async () => {
  const { guest, a, b, tab, join, enter } = await fixture();
  await join(a.id).expect(200);
  expect(await enter(b.id, true)).toMatchObject({ code: 'INVALID_STATE' });
  expect(await enter(a.id)).toMatchObject({ ok: true, data: { isLurker: false } });
  const sibling = await connect(guest.token);
  expect(await enter(a.id, false, sibling)).toMatchObject({ ok: true });
  expect(await tab.emitWithAck('room:leave', { roomId: a.id })).toEqual({ ok: true, data: { state: 'still_seated' } });
  expect(await enter(b.id, true)).toMatchObject({ code: 'INVALID_STATE' });
  expect(await sibling.emitWithAck('room:leave', { roomId: a.id })).toEqual({ ok: true, data: { state: 'released' } });
  expect(await enter(b.id, true)).toMatchObject({ ok: true });
});

test('a failed HTTP seat creates no claim and a pending seat expires at the existing attendance cutoff', async () => {
  const { guest, a, b, tab, join, enter } = await fixture();
  await join(crypto.randomUUID()).expect(404);
  expect(await enter(b.id, true)).toMatchObject({ ok: true });
  expect(await tab.emitWithAck('room:leave', { roomId: b.id })).toEqual({ ok: true, data: { state: 'released' } });
  await join(a.id).expect(200);
  expect(await enter(b.id, true)).toMatchObject({ code: 'INVALID_STATE' });
  await db.query("UPDATE room_sessions SET started_at=started_at-interval '31 seconds' WHERE id=$1", [a.activeSessionId]);
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '31 seconds',
    last_seen_at=last_seen_at-interval '31 seconds' WHERE session_id=$1 AND user_id=$2`,
  [a.activeSessionId, guest.user.id]);
  expect(await enter(b.id, true)).toMatchObject({ ok: true });
  await runJob('attendance');
  expect((await db.query('SELECT left_at FROM session_participants WHERE session_id=$1 AND user_id=$2',
    [a.activeSessionId, guest.user.id])).rows).toEqual([{ left_at: expect.any(Date) }]);
});
