import { test, expect } from 'vitest';
import { setup, expectNoEvent, waitFor } from '../../helpers/socket.ts';
import { db } from '../../helpers/fixtures.ts';
test('host closes and removes members, guest alone receives denial', async () => {
  const { account, host, guest, ids, both } = await setup();
  const { roomId } = ids;
  guest.emit('room:close', { roomId });
  await Promise.all([
    expectNoEvent(host, 'room:close:error'),
    expect(waitFor(guest, 'room:close:error')).resolves.toEqual({
      roomId,
      message: 'Only the room creator can close this room.',
    }),
  ]);
  host.emit('room:close', { roomId });
  expect(await both('room:closed')).toEqual({
    roomId,
    closedByUserId: account.user.id,
    message: 'The room host has closed this room.',
  });
  expect((await db.query('SELECT status FROM study_rooms WHERE id=$1', [roomId])).rows[0].status).toBe(
    'archived',
  );
  host.emit('question:ask', { roomId, body: 'gone' });
  await Promise.all([expectNoEvent(host, 'question:new'), expectNoEvent(guest, 'question:new')]);
});
