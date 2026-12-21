import { setTimeout as delay } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import { setup } from '../../helpers/socket.ts';

test('socket DB errors are logged without events or unhandled rejections', async () => {
  const { host, ids, both } = await setup();
  const rejection = vi.fn();
  const received = vi.fn();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  process.on('unhandledRejection', rejection);
  host.onAny(received);
  try {
    const events = ['room:phase:set', 'room:close', 'pomodoro:start', 'pomodoro:pause', 'pomodoro:resume', 'pomodoro:cancel'];
    for (const event of events) host.emit(event, { roomId: 'not-a-uuid', phase: 'DISCUSSION' });
    host.emit('pomodoro:start', { ...ids, sessionId: 'invalid' });
    await delay(300);
    expect(rejection).not.toHaveBeenCalled();
    expect(received).not.toHaveBeenCalled();
    for (const event of events) expect(log).toHaveBeenCalledWith('[socket ' + event + ']', expect.anything());
    expect(log).toHaveBeenCalledTimes(events.length + 1);
    expect(host.connected).toBe(true);
    host.emit('participant:status', { roomId: ids.roomId, status: 'coding' });
    expect(await both('participant:status')).toMatchObject({ roomId: ids.roomId, status: 'coding' });
  } finally {
    process.off('unhandledRejection', rejection);
    host.offAny(received);
    log.mockRestore();
  }
});
