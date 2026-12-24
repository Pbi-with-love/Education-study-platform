import { errors } from '../../helpers/boot.ts';
import { db } from '../../helpers/fixtures.ts';
import { expect, test, vi } from 'vitest';
import { setup } from '../../helpers/socket.ts';

test('socket DB errors are logged without events or unhandled rejections', async () => {
  const { host, ids, both } = await setup();
  const rejection = vi.fn();
  const received = vi.fn();
  const log = errors();
  process.on('unhandledRejection', rejection);
  host.onAny(received);
  try {
    const events = [
      'room:phase:set',
      'room:close',
      'pomodoro:start',
      'pomodoro:pause',
      'pomodoro:resume',
      'pomodoro:cancel',
    ];
    for (const event of events) {
      expect(
        await host.timeout(2000).emitWithAck(event, { roomId: 'bad', phase: 'DISCUSSION' }),
      ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    }
    expect(log()).toHaveLength(0);
    expect(received).not.toHaveBeenCalled();
    await host.timeout(2000).emitWithAck('room:phase:set', { ...ids, phase: 'DISCUSSION' });
    received.mockClear();
    await db.query('DELETE FROM room_sessions WHERE id=$1', [ids.sessionId]);
    for (const event of ['chat:send', 'pomodoro:start']) {
      expect(await host.timeout(2000).emitWithAck(event, { ...ids, body: 'hi' })).toEqual({
        ok: false,
        code: 'INTERNAL',
        message: 'Something went wrong.',
      });
      expect(log()).toContainEqual(expect.objectContaining({ msg: '[socket ' + event + ']', err: expect.anything() }));
    }
    expect(log()).toHaveLength(2);
    expect(rejection).not.toHaveBeenCalled();
    expect(received).not.toHaveBeenCalled();
    expect(host.connected).toBe(true);
    host.emit('participant:status', { roomId: ids.roomId, status: 'coding' });
    expect(await both('participant:status')).toMatchObject({ roomId: ids.roomId, status: 'coding' });
  } finally {
    process.off('unhandledRejection', rejection);
    host.offAny(received);

  }
});
