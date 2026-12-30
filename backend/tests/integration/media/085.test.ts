import { expect, test, vi } from 'vitest';
import { allowed, fixture, instance, provider, publish, request, send, target, tick } from '../../helpers/media/source-fixture.ts';
import { connect } from '../../helpers/socket.ts';

const pending = { ok: true, data: { status: 'pending', revision: expect.any(Number) } };
const stopped = { ok: true, data: { status: 'stopped', revision: expect.any(Number) } };

test('reserves four cameras and one screen atomically, independently of microphones', async () => {
  const f = await fixture(5, true);
  expect(await f.source(5, 'camera')).toMatchObject({ code: 'READ_ONLY' });
  const [cameras, screens, mics] = await Promise.all([
    Promise.all(f.calls.slice(0, 5).map((_, i) => f.source(i, 'camera'))),
    Promise.all([f.source(0, 'screen_share'), f.source(1, 'screen_share')]),
    Promise.all(f.calls.slice(0, 5).map((_, i) => f.source(i, 'microphone'))),
  ]);
  expect(cameras.filter(response => response.ok)).toHaveLength(4);
  expect(cameras.filter(response => !response.ok)).toMatchObject([{ code: 'SOURCE_FULL' }]);
  expect(screens.filter(response => response.ok)).toHaveLength(1);
  expect(screens.filter(response => !response.ok)).toMatchObject([{ code: 'SOURCE_FULL' }]);
  for (const response of [...cameras.filter(value => value.ok), ...screens.filter(value => value.ok), ...mics])
    expect(response).toMatchObject(pending);
  for (const [i, call] of f.calls.slice(0, 5).entries()) {
    expect(allowed.get(target(call).identity)).toEqual(expect.arrayContaining(
      cameras[i].ok ? ['microphone', 'camera'] : ['microphone']));
    expect(allowed.get(target(call.screen!).identity)).toEqual(screens[i]?.ok ? ['screen_share'] : []);
  }
});

test('keeps pending and revoking slots until an expired reservation is verified removed', async () => {
  const f = await fixture();
  const statuses = vi.fn();
  f.tabs[0].on('media:source-status', statuses);
  const start = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
  try {
    expect(await f.source(0, 'screen_share')).toMatchObject(pending);
    clock.mockReturnValue(start + 14_999);
    await tick();
    expect(await f.source(1, 'screen_share')).toMatchObject({ code: 'SOURCE_FULL' });
    clock.mockReturnValue(start + 15_000);
    await tick();
    expect(allowed.get(target(f.calls[0].screen!).identity)).toEqual([]);
    await vi.waitFor(() => expect(statuses).toHaveBeenCalledWith(expect.objectContaining({
      ...f.command(0), source: 'screen_share', status: 'stopped',
    })));
    expect(await f.source(1, 'screen_share')).toMatchObject(pending);
  } finally { clock.mockRestore(); }
});

test('checks strict commands, socket ownership, epoch, and conflicting retries', async () => {
  const f = await fixture();
  const [host, member] = f.tabs;
  const command = { ...f.command(0), ...request(), source: 'camera', enabled: true };
  for (const changed of [{ enabled: 'true' }, { source: 'screen_share_audio' }, { sources: [] }])
    expect(await send(host, 'media:source', { ...command, ...changed })).toMatchObject({ code: 'INVALID_INPUT' });
  expect(await send(member, 'media:source', command)).toMatchObject({ code: 'INVALID_STATE' });
  expect(await send(host, 'media:source', { ...command, mediaEpoch: command.mediaEpoch + 1 }))
    .toMatchObject({ code: 'INVALID_STATE' });
  const first = await send(host, 'media:source', command);
  expect(first).toMatchObject(pending);
  expect(await send(host, 'media:source', command)).toEqual(first);
  expect(await send(host, 'media:source', { ...command, enabled: false })).toMatchObject({ code: 'INVALID_STATE' });
});

test('only verified sources reach the right recipients and replay with snapshot flags', async () => {
  const f = await fixture(2, true);
  const [, seated, watch] = f.tabs;
  const outsider = await connect(f.users[1].token);
  const seen = [seated, watch, outsider].map(tab => {
    const record = vi.fn();
    tab.on('media:state', record);
    return record;
  });
  const identity = target(f.calls[0]).identity;
  const screenIdentity = target(f.calls[0].screen!).identity;
  const base = { roomId: f.roomId, sessionId: f.sessionId, mediaEpoch: f.calls[0].mediaEpoch, identity,
    userId: f.users[0].user.id, revision: expect.any(Number) };
  expect(await f.source(0, 'camera')).toMatchObject(pending);
  expect(seen[0]).not.toHaveBeenCalled();
  await publish(f.calls[0], 'camera');
  expect(await f.source(0, 'screen_share')).toMatchObject(pending);
  await publish(f.calls[0].screen!, 'screen_share');
  await vi.waitFor(() => {
    expect(seen[0]).toHaveBeenLastCalledWith({ ...base, screenIdentity, sources: ['camera', 'screen_share'] });
    expect(seen[1]).toHaveBeenLastCalledWith({ ...base, sources: ['camera'] });
    expect(seen[2]).not.toHaveBeenCalled();
  });
  const flags = (response: { data: { participants: { userId: string }[] } }) =>
    response.data.participants.find(participant => participant.userId === f.users[0].user.id);
  expect(flags(await f.join(seated))).toMatchObject({ isMicOn: false, isCameraOn: true, isScreenSharing: true });
  expect(flags(await f.join(watch, true))).toMatchObject({ isMicOn: false, isCameraOn: true, isScreenSharing: false });
  await f.join(outsider);
  await vi.waitFor(() => expect(seen[2]).toHaveBeenCalledWith({ ...base, screenIdentity, sources: ['camera', 'screen_share'] }));
  expect(await f.source(0, 'camera', false)).toMatchObject(stopped);
});

test.each(['duplicate', 'unexpected'] as const)('quarantines %s provider tracks without changing attendance', async anomaly => {
  const f = await fixture();
  expect(await f.source(0, 'camera')).toMatchObject(pending);
  await publish(f.calls[0], 'camera');
  const value = target(f.calls[0]);
  instance(f.calls[0])!.tracks.push({ sid: crypto.randomUUID(), source: anomaly === 'duplicate' ? 'camera' : null });
  await tick();
  await vi.waitFor(() => expect(provider.deleteRoom).toHaveBeenCalledWith(value.room));
  expect(await f.chat(0)).toMatchObject({ ok: true });
  expect(await f.chat(1)).toMatchObject({ ok: true });
});

test('browser end removes the source and disables publish when it was the last source', async () => {
  const f = await fixture();
  const statuses = vi.fn();
  f.tabs[0].on('media:source-status', statuses);
  expect(await f.source(0, 'camera')).toMatchObject(pending);
  await publish(f.calls[0], 'camera');
  instance(f.calls[0])!.tracks = [];
  await tick();
  expect(allowed.get(target(f.calls[0]).identity)).toEqual([]);
  await vi.waitFor(() => expect(statuses.mock.calls.map(([state]) => state.status)).toEqual(['active', 'stopped']));
});

test('a late successful publication update cannot revive a leaving grant', async () => {
  const f = await fixture();
  const entered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const update = provider.setPermissions.getMockImplementation()!;
  provider.setPermissions.mockImplementationOnce(async (endpoint, permissions) => {
    entered.resolve();
    await finish.promise;
    await update(endpoint, permissions);
  });
  const enable = f.source(0, 'camera');
  void enable.catch(() => {});
  try {
    await Promise.race([entered.promise, enable.then(() => { throw Error('Provider was not called'); })]);
    f.tabs[0].disconnect();
    await vi.waitFor(() => expect(provider.deleteRoom).toHaveBeenCalledWith(target(f.calls[0]).room));
  } finally { finish.resolve(); }
  await tick();
  expect(instance(f.calls[0])).toBeUndefined();
  expect(await f.chat(1)).toMatchObject({ ok: true });
});
