import { expect, test, vi } from 'vitest';
import { fixture, instance, publish, request, send } from '../../helpers/media/source-fixture.ts';

test('Deep focus leaves the active media call while retaining the same seat and session', async () => {
  const f = await fixture();
  const states = vi.fn();
  f.tabs[0].on('media:state', states);
  expect(await f.source(1, 'microphone')).toMatchObject({ ok: true });
  await publish(f.calls[1], 'microphone');
  expect(await send(f.tabs[1], 'media:leave', { ...f.command(1), ...request() }))
    .toMatchObject({ ok: true, data: { status: 'stopped' } });
  expect(instance(f.calls[1])).toBeUndefined();
  expect(instance(f.calls[1].screen!)).toBeUndefined();
  await vi.waitFor(() => expect(states).toHaveBeenLastCalledWith(expect.objectContaining({
    userId: f.users[1].user.id, sources: [],
  })));
  expect(await f.chat(0)).toMatchObject({ ok: true });
  expect(await f.chat(1)).toMatchObject({ ok: true });
  expect((await f.join(f.tabs[1])).data).toMatchObject({
    sessionId: f.sessionId, participants: expect.arrayContaining([expect.objectContaining({ userId: f.users[1].user.id })]),
  });
});
