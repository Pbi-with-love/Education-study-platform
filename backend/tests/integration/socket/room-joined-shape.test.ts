import { expect, test } from 'vitest';
import { setup, waitFor } from '../../helpers/socket.ts';

test.each([false, true])('room:joined has exactly the public fields (lurk=%s)', async (lurk) => {
  const { guest, ids } = await setup(false);
  const joined = waitFor(guest, 'room:joined');
  guest.emit('room:join', { ...ids, lurk });
  const payload = await joined;
  expect(payload.isLurker).toBe(lurk);
  expect(Object.keys(payload).sort()).toEqual([
    'isLurker', 'participants', 'phase', 'pomodoroState', 'roomId', 'selfSocketId', 'sessionId',
  ]);
});
