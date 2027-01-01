import { beforeEach, expect, test, vi } from 'vitest';
import type { MediaParticipant, MediaTarget } from '../../../src/modules/media/index.ts';
import { runJob } from '../../helpers/boot.ts';
import { createRoom, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

const { provider, rooms, issued } = vi.hoisted(() => {
  const rooms = new Map<string, Map<string, MediaParticipant>>();
  const issued = new Map<string, MediaTarget>();
  return { rooms, issued, provider: {
    createRoom: vi.fn(async (room: string) => { rooms.set(room, new Map()); }),
    issueJoinCredential: vi.fn(async (target: MediaTarget) => {
      const token = crypto.randomUUID();
      issued.set(token, target);
      return { url: 'ws://127.0.0.1:7880', token, expiresAt: new Date(Date.now() + 60_000).toISOString() };
    }),
    setPermissions: vi.fn(async (_target: MediaTarget, _permissions: object) => {}),
    listParticipants: vi.fn(async (room: string) => [...(rooms.get(room)?.values() ?? [])]),
    removeParticipant: vi.fn(async (room: string, identity: string) => { rooms.get(room)?.delete(identity); }),
    deleteRoom: vi.fn(async (room: string) => { rooms.delete(room); }),
    roomExists: vi.fn(async (room: string) => rooms.has(room)),
  } };
});

vi.mock('../../../src/main/start.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../src/main/start.ts')>();
  return { startServer: (...args: Parameters<typeof original.startServer>) =>
    Reflect.apply(original.startServer, undefined, [...args.slice(0, 3), provider]) };
});

beforeEach(() => {
  vi.clearAllMocks();
  issued.clear();
});

type Tab = Awaited<ReturnType<typeof connect>>;
const send = (tab: Tab, event: string, body: object) => tab.timeout(1400).emitWithAck(event, body);
const request = () => ({ requestId: crypto.randomUUID() });

function target(credential: { token: string }) {
  const value = issued.get(credential.token);
  if (!value) throw Error('Expected a simulated provider credential');
  return value;
}

function providerJoin(value: MediaTarget) {
  const participant = { identity: value.identity, sid: crypto.randomUUID(), tracks: [] };
  rooms.get(value.room)?.set(value.identity, participant);
  return participant;
}

function holdPermission(endpoint: MediaTarget) {
  const entered = Promise.withResolvers<void>();
  const outcome = Promise.withResolvers<void>();
  const original = provider.setPermissions.getMockImplementation()!;
  provider.setPermissions.mockImplementation(async (target, permissions) => {
    if (target.identity === endpoint.identity) {
      entered.resolve();
      await outcome.promise;
    } else await original(target, permissions);
  });
  const tick = runJob('media');
  const waiting = Promise.race([entered.promise, tick.then(() => { throw Error('Permission update never started'); })]);
  return {
    waiting,
    async finish(ok: boolean) {
      if (ok) outcome.resolve();
      else outcome.reject(Error('Simulated permission failure'));
      await tick;
      provider.setPermissions.mockImplementation(original);
    },
  };
}

test.each([true, false])('delayed update success=%s leaves one renewal after the old pending screen stays visible', async oldSucceeds => {
  const [owner, viewer] = await Promise.all([register(), register()]);
  const { id: roomId } = await createRoom(owner);
  const [host, watch] = await Promise.all([connect(owner.token), connect(viewer.token)]);
  expect(await send(host, 'room:join', { roomId })).toMatchObject({ ok: true });
  expect(await send(watch, 'room:join', { roomId, lurk: true })).toMatchObject({ ok: true });
  const join = async (tab: Tab) => {
    const ack = await send(tab, 'media:join', { roomId, ...request() });
    expect(ack).toMatchObject({ ok: true });
    return ack.data;
  };
  const initial = await join(host);
  const screen = target(initial.screen);
  providerJoin(target(await join(watch)));
  await runJob('media');
  const old = providerJoin(screen);
  const held = holdPermission(screen);
  const revoked = vi.fn();
  host.on('media:revoked', revoked);

  let renewed;
  try {
    await held.waiting;
    const rejoin = waitFor(host, 'media:rejoin');
    void rejoin.catch(() => {});
    expect(await send(host, 'room:preview:set', { roomId, ...request(), enabled: false }))
      .toMatchObject({ ok: true, data: { pending: false } });
    expect(await rejoin).toMatchObject({ grantId: initial.grantId });
    renewed = await join(host);
    expect(renewed.grantId).not.toBe(initial.grantId);
    expect(target(renewed.screen)).toEqual(screen);
    providerJoin(target(renewed));
  } finally { await held.finish(oldSucceeds); }

  await runJob('media');
  expect(rooms.get(screen.room)?.get(screen.identity)).toBe(old);
  expect(revoked).not.toHaveBeenCalled();

  const replacement = providerJoin(screen);
  await runJob('media');
  expect(rooms.get(screen.room)?.get(screen.identity)).toBe(replacement);
  expect(provider.setPermissions.mock.calls.filter(([value]) => value.identity === screen.identity)).toHaveLength(3);
  expect(revoked).not.toHaveBeenCalled();

  const denied = waitFor(host, 'media:revoked');
  void denied.catch(() => {});
  providerJoin(screen);
  await runJob('media');
  expect(await denied).toMatchObject({ grantId: renewed.grantId, pending: true });
  expect(rooms.has(screen.room)).toBe(false);
});
