import { test, expect } from 'vitest';
import { setup, expectNoEvent, connect } from '../../helpers/socket.ts';
test('membership and status changes broadcast to room', async () => {
  const {
    account,
    host,
    ids: { roomId },
    both,
  } = await setup();
  const outsider = await connect(account.token);
  outsider.emit('participant:status', { roomId, status: 'coding' });
  await expectNoEvent(host, 'participant:status');
  host.emit('participant:status', { roomId, status: 'bad' });
  await expectNoEvent(host, 'participant:status');
  host.emit('participant:status', { roomId, status: 'coding' });
  expect(await both('participant:status')).toEqual({
    roomId,
    socketId: host.id,
    userId: account.user.id,
    status: 'coding',
  });
});
