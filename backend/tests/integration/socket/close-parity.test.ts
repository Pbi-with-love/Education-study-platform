import { expect, test } from 'vitest';
import { setup, expectNoEvent } from '../../helpers/socket.ts';
import { api, db, register } from '../../helpers/fixtures.ts';

test('HTTP close notifies and removes every socket', async () => {
  const { host, guest, ids, account, both } = await setup();
  const { roomId } = ids;
  const closed = both('room:closed');
  await api.post('/api/rooms/' + roomId + '/close').set(account.auth)
    .expect(200, { ok: true, roomId, message: 'Room closed successfully.' });
  expect(await closed).toEqual({
    roomId, closedByUserId: account.user.id, message: 'The room host has closed this room.',
  });
  host.emit('chat:send', { ...ids, body: 'after close' });
  await Promise.all([host, guest].map((s) => expectNoEvent(s, 'chat:new')));
});

test.each(['HTTP', 'socket'])('%s close clears last session and marks all members left', async (path) => {
  const { account, host, ids, both } = await setup();
  const member = await register();
  const room = '/api/rooms/' + ids.roomId;
  await api.post(room + '/join').set(member.auth).expect(200);
  const last = () => api.get('/api/users/last-session').set(member.auth).expect(200);
  expect((await last()).body.room.id).toBe(ids.roomId);
  if (path === 'HTTP') await api.post(room + '/close').set(account.auth).expect(200);
  else {
    host.emit('room:close', ids);
    await both('room:closed');
  }
  expect((await last()).body.room).toBeNull();
  const result = await db.query(
    `SELECT count(*) FROM session_participants sp JOIN room_sessions rs ON rs.id=sp.session_id
     WHERE rs.room_id=$1 AND sp.left_at IS NULL`, [ids.roomId],
  );
  expect(result.rows[0].count).toBe('0');
});
