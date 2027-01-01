import { expect, test } from 'vitest';
import { vacate } from '../../helpers/fixtures.ts';
import { setup, waitFor } from '../../helpers/socket.ts';

test.each([false, true])('room:joined has exactly the public fields (lurk=%s)', async (lurk) => {
  const { member, guest, ids } = await setup(false);
  if (lurk) await vacate(member); // Watch and a held chair exclude each other (091)
  const joined = waitFor(guest, 'room:joined');
  guest.emit('room:join', { ...ids, lurk });
  const payload = await joined;
  expect(payload.isLurker).toBe(lurk);
  expect(Object.keys(payload).sort()).toEqual([
    'isLurker', 'participants', 'phase', 'pomodoroState', 'roomId', 'selfSocketId', 'sessionId',
  ]);
});
