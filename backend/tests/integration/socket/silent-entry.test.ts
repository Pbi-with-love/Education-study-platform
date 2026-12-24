import { Socket } from 'socket.io';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';

async function counts() {
  const tables = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  return (await db.query(tables.rows.map(({ name }) => `SELECT count(*) FROM ${name}`).join(' UNION ALL '))).rows;
}

async function fixture(visibility = 'public') {
  const host = await register(), guest = await register();
  const { id: roomId, activeSessionId: sessionId } = await createRoom(host, undefined, { visibility, maxCapacity: 2 });
  const url = '/api/rooms/' + roomId;
  const join = (inviteCode?: string) => api.post(url + '/join').set(guest.auth).send({ silent: true, inviteCode });
  const read = (inviteCode?: string) => api.get(url + '/messages').set(guest.auth).query({ inviteCode });
  const watch = async (inviteCode?: string) => {
    const tab = await connect(guest.token);
    const ack = await tab.timeout(5000).emitWithAck('room:join', { roomId, lurk: true, inviteCode });
    return { tab, ack };
  };
  return { host, guest, roomId, sessionId, url, join, read, watch };
}

test('direct silent socket, read-only chat, disconnect, reconnect and HTTP leave all tables and progress unchanged', async () => {
  const { host, guest, roomId, sessionId, url, join, read, watch } = await fixture();
  await api.post(url + '/join').set((await register()).auth).expect(200);
  const owner = await connect(host.token);
  expect(await owner.timeout(5000).emitWithAck('room:join', { roomId, sessionId })).toMatchObject({ ok: true });
  await drain();
  const state = async () => ({
    rows: await counts(),
    membership: (await db.query('SELECT * FROM room_members WHERE room_id=$1 ORDER BY id', [roomId])).rows,
    stays: (await db.query('SELECT * FROM session_participants WHERE session_id=$1 ORDER BY id', [sessionId])).rows,
    history: (await api.get('/api/rooms').set(guest.auth).expect(200)).body.history,
    summary: (await api.get('/api/sessions/' + sessionId + '/summary').set(host.auth).expect(200)).body,
    account: await Promise.all(['last-session', 'profile', 'metrics', 'achievements', 'feed'].map(async path =>
      (await api.get('/api/users/' + path).set(guest.auth).expect(200)).body)),
  });
  const before = await state();
  for (let i = 0; i < 2; i++) {
    const { tab, ack } = await watch();
    expect(ack).toMatchObject({ ok: true, data: { isLurker: true } });
    expect(await tab.timeout(5000).emitWithAck('chat:send', { roomId, sessionId, body: 'hi' }))
      .toMatchObject({ code: 'READ_ONLY' });
    tab.disconnect();
  }
  expect((await join().expect(200)).body).toMatchObject({ sessionId, room: { id: roomId, participantCount: 0 } });
  await read().expect(200);
  await drain();
  expect(await state()).toEqual(before);
});

test('silent HTTP skips stale sweep, preserves membership and never reopens a session', async () => {
  const { guest, roomId, sessionId, url, join } = await fixture();
  await api.post(url + '/join').set(guest.auth).expect(200);
  await db.query("UPDATE room_sessions SET started_at=started_at-interval '60 seconds' WHERE id=$1", [sessionId]);
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '60 seconds',
    last_seen_at=last_seen_at-interval '60 seconds' WHERE session_id=$1`, [sessionId]);
  const members = async () => (await db.query('SELECT * FROM room_members WHERE room_id=$1 ORDER BY id', [roomId])).rows;
  const before = await members();
  expect((await join().expect(200)).body.sessionId).toBe(sessionId);
  expect(await members()).toEqual(before);
  await db.query('UPDATE session_participants SET left_at=clock_timestamp() WHERE session_id=$1', [sessionId]);
  await db.query('UPDATE room_sessions SET ended_at=clock_timestamp() WHERE id=$1', [sessionId]);
  expect((await join().expect(200)).body).toMatchObject({ sessionId: null, room: { activeSessionId: null } });
  expect(await members()).toEqual(before);
});

test('private invite shared by socket recheck, silent HTTP and messages until revoked', async () => {
  const { host, url, watch, join, read } = await fixture('private');
  const invite = (await api.post(url + '/invites').set(host.auth).expect(201)).body.invite;
  expect((await watch()).ack).toMatchObject({ code: 'INVITE_REQUIRED' });
  const { ack, tab } = await watch(invite.code);
  expect(ack).toMatchObject({ ok: true });
  tab.disconnect();
  await read(invite.code).expect(200);
  await join(invite.code).expect(200);
  await api.delete('/api/invites/' + invite.id).set(host.auth).expect(200);
  expect((await watch(invite.code)).ack).toMatchObject({ code: 'INVITE_INVALID' });
  for (const request of [join, read])
    expect((await request(invite.code).expect(403)).body.code).toBe('INVITE_INVALID');
});

test('visible outsider needs membership and close between registration and recheck detaches viewer', async () => {
  const { guest, roomId, watch } = await fixture();
  const visible = await connect(guest.token);
  expect(await visible.timeout(5000).emitWithAck('room:join', { roomId })).toMatchObject({ code: 'NOT_A_MEMBER' });
  const original = Socket.prototype.join;
  const spy = vi.spyOn(Socket.prototype, 'join').mockImplementation(async function (this: Socket, rooms) {
    await original.call(this, rooms);
    if (rooms === roomId) await db.query("UPDATE study_rooms SET status='archived' WHERE id=$1", [roomId]);
  });
  try {
    const { tab, ack } = await watch();
    expect(ack).toMatchObject({ code: 'ROOM_CLOSED' });
    expect(await tab.timeout(5000).emitWithAck('room:leave', { roomId })).toMatchObject({ code: 'NOT_IN_ROOM' });
  } finally { spy.mockRestore(); }
});
