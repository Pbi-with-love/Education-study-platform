import { expect, test, vi } from 'vitest';
import { setup, expectNoEvent, waitFor } from '../../helpers/socket.ts';
import { db } from '../../helpers/fixtures.ts';

test('live chat uses the saved uuid and timestamp and accepts reactions', async () => {
  const { host, guest, ids, both } = await setup();
  host.emit('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  await waitFor(host, 'room:phase:changed');
  host.emit('chat:send', { ...ids, body: 'hello' });
  const chat = await both('chat:new');
  expect(chat.id).toMatch(/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  const { rows } = await db.query('SELECT id, created_at FROM room_messages WHERE room_id=$1', [ids.roomId]);
  expect(chat).toMatchObject({ id: rows[0].id, createdAt: rows[0].created_at.toISOString() });
  const payload = { roomId: ids.roomId, messageId: chat.id, reaction: '🔥' };
  guest.emit('reaction:send', payload);
  expect(await both('reaction:new')).toMatchObject(payload);
});

test('failed chat insert logs without broadcasting or disconnecting', async () => {
  const { host, guest, ids } = await setup();
  host.emit('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  await waitFor(host, 'room:phase:changed');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await db.query('DELETE FROM room_sessions WHERE id=$1', [ids.sessionId]);
    host.emit('chat:send', { ...ids, body: 'hello' });
    await Promise.all([host, guest].map((s) => expectNoEvent(s, 'chat:new')));
    expect(log).toHaveBeenCalledWith('[socket chat:send]', expect.anything());
    expect(host.connected).toBe(true);
  } finally {
    log.mockRestore();
  }
});
