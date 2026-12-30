import { expect, test, vi } from 'vitest';
import { allowed, fixture, instance, provider, providerJoin, request, rooms, send, target, tick } from '../../helpers/media/source-fixture.ts';
import { deliver } from '../../helpers/media/webhook.ts';

vi.hoisted(() => Object.assign(process.env, {
  LIVEKIT_URL: 'ws://127.0.0.1:7880', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret', LIVEKIT_ROOM_AUTO_CREATE: 'false',
}));

const event = (room: string, name = 'track_published') => ({ event: name, id: crypto.randomUUID(), room: { name: room } });

test('a published source becomes active on the notice, without waiting for the job', async () => {
  const f = await fixture();
  const statuses = vi.fn();
  f.tabs[0].on('media:source-status', statuses);
  expect(await f.source(0, 'camera')).toMatchObject({ ok: true });
  instance(f.calls[0])!.tracks.push({ sid: crypto.randomUUID(), source: 'camera' });
  expect((await deliver(event(target(f.calls[0]).room))).status).toBe(200);
  await vi.waitFor(() => expect(statuses).toHaveBeenCalledWith(expect.objectContaining({ source: 'camera', status: 'active' })));
});

test('a second client that publishes with an older credential is cut off on the notice', async () => {
  const f = await fixture();
  const { room } = target(f.calls[0]);
  providerJoin(f.calls[0]);
  instance(f.calls[0])!.tracks.push({ sid: crypto.randomUUID(), source: 'camera' });
  expect((await deliver(event(room))).status).toBe(200);
  await vi.waitFor(() => expect(rooms.has(room)).toBe(false));
  expect(await f.chat(0)).toMatchObject({ ok: true });
});

test('unsigned, forged, altered and oversized notices are refused and check nothing', async () => {
  const f = await fixture();
  const notice = event(target(f.calls[0]).room);
  provider.listParticipants.mockClear();
  const altered = JSON.stringify({ ...notice, id: 'altered' });
  const refused = await Promise.all([
    deliver(notice, { auth: '' }), deliver(notice, { auth: 'not-a-token' }),
    deliver(notice, { secret: 'another-secret' }), deliver(notice, { sent: altered }),
  ]);
  expect(refused.map(({ status }) => status)).toEqual([401, 401, 401, 401]);
  expect((await deliver({ ...notice, padding: 'x'.repeat(200_000) })).status).toBe(413);
  await new Promise(resolve => { setTimeout(resolve, 50); });
  expect(provider.listParticipants).not.toHaveBeenCalled();
});

test('notices for other rooms or other events are accepted and ignored', async () => {
  const f = await fixture();
  provider.listParticipants.mockClear();
  const { room } = target(f.calls[0]);
  for (const notice of [event('someone-elses-room'), event(room, 'room_started'), { event: 'participant_joined' }])
    expect((await deliver(notice)).status).toBe(200);
  await new Promise(resolve => { setTimeout(resolve, 50); });
  expect(provider.listParticipants).not.toHaveBeenCalled();
});

test('a burst of repeated notices during a join shares its checks and never costs the caller the call', async () => {
  const f = await fixture(2);
  const [, member] = f.tabs;
  expect(await send(member, 'media:leave', { ...f.command(1), ...request() })).toMatchObject({ ok: true });
  await tick();
  const call = await vi.waitFor(async () => {
    const ack = await send(member, 'media:join', { roomId: f.roomId, ...request() });
    expect(ack).toMatchObject({ ok: true });
    return ack.data;
  });
  const { room, identity } = target(call);
  const slow = provider.setPermissions.getMockImplementation()!;
  provider.setPermissions.mockImplementation(async (...args) => {
    await new Promise(resolve => { setTimeout(resolve, 100); });
    await slow(...args);
  });
  try {
    provider.listParticipants.mockClear();
    provider.setPermissions.mockClear();
    providerJoin(call);
    const notice = event(room, 'participant_joined');
    const answers = await Promise.all([...Array.from({ length: 20 }, () => deliver(notice)), tick()]);
    expect(answers.slice(0, 20).every(answer => (answer as Response).status === 200)).toBe(true);
    await vi.waitFor(() => expect(allowed.has(identity)).toBe(true));
    await tick();
  } finally { provider.setPermissions.mockImplementation(slow); }
  // One admission, although twenty notices and two jobs asked for it.
  expect(provider.setPermissions.mock.calls.filter(([endpoint]) => endpoint.identity === identity)).toHaveLength(1);
  expect(provider.listParticipants.mock.calls.filter(([name]) => name === room).length).toBeLessThan(12);
  expect(rooms.get(room)?.has(identity)).toBe(true);
  expect(await send(member, 'media:source', { roomId: f.roomId, ...request(), grantId: call.grantId,
    mediaEpoch: call.mediaEpoch, source: 'microphone', enabled: true })).toMatchObject({ ok: true });
});
