import { expect, test, vi } from 'vitest';
import { fixture, instance, publish, send, tick } from '../../helpers/media/source-fixture.ts';

test('leaving a nonfinal seat ends its active media and keeps the remaining study session', async () => {
  const f = await fixture();
  const [host, seat] = f.tabs;
  const states = vi.fn();
  host.on('media:state', states);
  expect(await f.source(1, 'camera')).toMatchObject({ ok: true });
  await publish(f.calls[1], 'camera');
  expect(await send(seat, 'room:leave', { roomId: f.roomId })).toMatchObject({ ok: true });
  await tick();
  await vi.waitFor(() => {
    expect(instance(f.calls[1])).toBeUndefined();
    expect(instance(f.calls[1].screen!)).toBeUndefined();
    expect(states).toHaveBeenLastCalledWith(expect.objectContaining({ userId: f.users[1].user.id, sources: [] }));
  });
  expect(await f.chat(0)).toMatchObject({ ok: true });
  expect(await f.chat(1)).toMatchObject({ code: 'NOT_IN_ROOM' });
});
