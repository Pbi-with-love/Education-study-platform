import { test, expect } from 'vitest';
import { db } from '../../helpers/fixtures.ts';
import { runJob } from '../../helpers/boot.ts';
import { setup } from '../../helpers/socket.ts';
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
    expect(await guest.timeout(2000).emitWithAck('pomodoro:' + action, ids))
      .toMatchObject({ code: 'NOT_CONTROLLER' });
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
  const ended = both('pomodoro:ended');
  await db.query("UPDATE pomodoro_cycles SET ends_at=started_at WHERE room_id=$1 AND sync_status='running'", [roomId]);
  await runJob('timer');
  expect(await ended).toEqual({ roomId, cycleType: 'short_break' });
});
