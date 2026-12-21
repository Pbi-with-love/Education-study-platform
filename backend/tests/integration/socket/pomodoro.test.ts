import { test, expect } from 'vitest';
import { setup, expectNoEvent } from '../../helpers/socket.ts';
test('host controls, pause/resume, cancel and timed end', async () => {
  const { host, guest, ids, both } = await setup();
  const { roomId } = ids;
  const running = {
    roomId,
    cycleType: 'focus',
    endsAt: expect.any(Number),
    status: 'running',
    remainingMs: null,
  };
  for (const action of ['start', 'pause', 'resume', 'cancel']) {
    guest.emit('pomodoro:' + action, ids);
    await expectNoEvent(host, action === 'cancel' ? 'pomodoro:ended' : 'pomodoro:sync');
    host.emit('pomodoro:' + action, ids);
    if (action === 'cancel') expect(await both('pomodoro:ended')).toEqual({ roomId });
    else
      expect(await both('pomodoro:sync')).toEqual(
        action === 'pause'
          ? { ...running, status: 'paused', remainingMs: expect.any(Number), endsAt: null }
          : running,
      );
  }
  host.emit('pomodoro:start', { ...ids, cycleType: 'short_break', durationMinutes: 0.01 });
  expect(await both('pomodoro:sync')).toEqual({ ...running, cycleType: 'short_break' });
  expect(await both('pomodoro:ended')).toEqual({ roomId, cycleType: 'short_break' });
});
