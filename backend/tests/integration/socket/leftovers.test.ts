import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { setup } from '../../helpers/socket.ts';

test('refresh skips zone catalogue for unchanged zone', async () => {
  const { user, res } = await register();
  await db.query("UPDATE user_profiles SET timezone='Europe/Helsinki' WHERE user_id=$1", [user.id]);
  const spy = vi.spyOn(pg.Client.prototype, 'query');
  try {
    await api.post('/api/auth/refresh').set('Cookie', res.headers['set-cookie'][0].split(';')[0])
      .send({ timeZone: 'Europe/Helsinki' }).expect(200);
    expect(spy.mock.calls.map(([sql]) => String(sql)).join(' ')).not.toContain('pg_timezone_names');
  } finally { spy.mockRestore(); }
});

test('reports have the moderator denial', async () => {
  const { ids } = await setup();
  const member = await register();
  await api.post('/api/rooms/' + ids.roomId + '/join').set(member.auth).expect(200);
  const result = await api.get('/api/rooms/' + ids.roomId + '/reports').set(member.auth).expect(403);
  expect(result.body).toMatchObject({ code: 'NOT_MODERATOR', message: 'Only the host or a moderator can do this.' });
});

test('after session end delete by room and report missing message', async () => {
  const { ids, host, guest } = await setup();
  await host.emitWithAck('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  const { data } = await guest.emitWithAck('chat:send', { ...ids, body: 'old' });
  await db.query('UPDATE room_sessions SET ended_at=clock_timestamp() WHERE id=$1', [ids.sessionId]);
  expect(await guest.emitWithAck('message:delete', { ...ids, messageId: data.id })).toEqual({ ok: true });
  expect(await host.emitWithAck('message:delete', { ...ids, messageId: crypto.randomUUID() }))
    .toMatchObject({ code: 'MESSAGE_NOT_FOUND' });
});
