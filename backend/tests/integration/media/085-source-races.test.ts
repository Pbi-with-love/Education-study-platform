import { expect, test, vi } from 'vitest';
import type { MediaSourceResult } from '@nexus/contracts';
import type { Database } from '../../../src/platform/db.ts';
import type { RoomSocket } from '../../../src/platform/socket.ts';
import { createMediaAccess, type MediaParticipant, type MediaProvider, type MediaTarget } from '../../../src/modules/media/index.ts';
import type { createMediaRepository } from '../../../src/modules/media/index.ts';

function gate() {
  const started = Promise.withResolvers<void>();
  const outcome = Promise.withResolvers<void>();
  return { entered: started.promise, release: outcome.resolve, reject: outcome.reject,
    async hold() { started.resolve(); await outcome.promise; } };
}

async function fixture() {
  const roomId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const user = { id: crypto.randomUUID() };
  const emit = vi.fn();
  const tab = {
    connected: true, emit, data: { user, roomId, sessionId, ready: true, roomVisit: {} },
  } as unknown as RoomSocket;
  const rooms = new Map<string, Map<string, MediaParticipant>>();
  const issued = new Map<string, MediaTarget>();
  let nextCommit: (() => Promise<void>) | undefined;
  const tx: Database = { query: vi.fn() };
  const methods = {
    reserve: async () => {},
    reserveParticipants: async () => {},
    advance: async () => 1,
    pending: async () => false,
    retiringRooms: async () => [],
    pendingParticipants: async () => false,
    pendingPreview: async () => false,
    names: async () => [],
    mark: async () => {},
    markParticipants: async () => {},
    forgetParticipants: async () => {},
    forget: async () => {},
  } satisfies Omit<ReturnType<typeof createMediaRepository>, 'transaction' | 'within'>;
  const repo: ReturnType<typeof createMediaRepository> = {
    ...methods,
    within: () => methods,
    async transaction(work) {
      const commit = nextCommit;
      nextCommit = undefined;
      const result = await work(methods, tx);
      await commit?.();
      return result;
    },
  };
  const provider = {
    async createRoom(room) { rooms.set(room, new Map()); },
    async issueJoinCredential(target) {
      const token = crypto.randomUUID();
      issued.set(token, target);
      return { url: 'ws://127.0.0.1:7880', token, expiresAt: new Date(60_000).toISOString() };
    },
    setPermissions: vi.fn<MediaProvider['setPermissions']>(async (target, { sources }) => {
      const participant = rooms.get(target.room)?.get(target.identity);
      if (participant) participant.tracks = participant.tracks.filter(track => track.source && sources.includes(track.source));
    }),
    listParticipants: vi.fn<MediaProvider['listParticipants']>(async room => structuredClone([...(rooms.get(room)?.values() ?? [])])),
    async removeParticipant(room, identity) { rooms.get(room)?.delete(identity); },
    deleteRoom: vi.fn<MediaProvider['deleteRoom']>(async room => { rooms.delete(room); }),
    async roomExists(room) { return rooms.has(room); },
  } satisfies MediaProvider;
  const access = createMediaAccess({ repo, provider, checkAccess: async () => ({ sessionId, role: 'member', revision: 1 }),
    previewConfirmed: () => {}, recipients: () => [tab], now: () => 0, newId: () => crypto.randomUUID() });
  const call = await access.join(tab, { roomId, requestId: crypto.randomUUID() });
  for (const token of [call.token, call.screen!.token]) {
    const target = issued.get(token)!;
    rooms.get(target.room)!.set(target.identity, { identity: target.identity, sid: crypto.randomUUID(), tracks: [] });
  }
  await access.reconcile();
  const target = issued.get(call.token)!;
  const publish = () => {
    rooms.get(target.room)!.get(target.identity)!.tracks.push({ sid: crypto.randomUUID(), source: 'camera' });
  };
  const command = (enabled = true) => ({
    roomId, grantId: call.grantId, mediaEpoch: call.mediaEpoch, requestId: crypto.randomUUID(), source: 'camera' as const, enabled,
  });
  return { access, tab, emit, roomId, user, provider, target, command, publish, onCommit(hook: () => Promise<void>) {
    nextCommit = hook;
  } };
}

test.each(['rotation', 'changed visit'] as const)('a track confirmation held at commit cannot publish state after %s', async invalidation => {
  const f = await fixture();
  expect(await f.access.source(f.tab, f.command())).toMatchObject({ status: 'pending' });
  f.publish();
  const commit = gate();
  const deletion = gate();
  const list = f.provider.listParticipants.getMockImplementation()!;
  let reads = 0;
  f.provider.listParticipants.mockImplementation(async room => {
    const participants = await list(room);
    if (room === f.target.room && ++reads === 2) f.onCommit(commit.hold);
    return participants;
  });
  const reconcile = f.access.reconcile();
  let rotated: Promise<void> | undefined;
  try {
    await Promise.race([commit.entered, reconcile.then(() => { throw Error('Track confirmation did not reach commit'); })]);
    if (invalidation === 'rotation') {
      const remove = f.provider.deleteRoom.getMockImplementation()!;
      f.provider.deleteRoom.mockImplementation(async room => {
        await deletion.hold();
        await remove(room);
      });
      rotated = f.access.moderation(f.roomId, f.user.id);
      await deletion.entered;
    } else {
      f.tab.data.roomVisit = {};
    }
    commit.release();
    await reconcile;
    expect(f.emit.mock.calls.filter(([event, state]) => event === 'media:state' && state.sources.length)).toEqual([]);
    expect(f.emit.mock.calls.filter(([event, state]) => event === 'media:source-status' && state.status === 'active')).toEqual([]);
  } finally {
    commit.release();
    deletion.release();
    await reconcile;
    await rotated;
    await f.access.drain();
  }
});

test('retry after a failed reservation commit never grants permission that the provider did not apply', async () => {
  const f = await fixture();
  const input = f.command();
  f.onCommit(async () => { throw Error('Simulated commit failure'); });
  await expect(f.access.source(f.tab, input)).rejects.toThrow();
  expect(f.provider.setPermissions).not.toHaveBeenCalledWith(f.target, expect.objectContaining({ sources: ['camera'] }));
  const outcome = await f.access.source(f.tab, input).catch((error: { code?: string }) => error);
  if ('status' in outcome && outcome.status === 'pending') {
    expect(f.provider.setPermissions).toHaveBeenCalledWith(f.target, { canSubscribe: true, sources: ['camera'] });
  } else {
    expect(outcome).toMatchObject({ code: expect.stringMatching(/^(INVALID_STATE|MEDIA_UNAVAILABLE)$/) });
  }
  await f.access.drain();
});

test('an in-flight disable failure cannot supersede the terminal stopped status from completed rotation', async () => {
  const f = await fixture();
  expect(await f.access.source(f.tab, f.command())).toMatchObject({ status: 'pending' });
  f.publish();
  await f.access.reconcile();
  const permission = gate();
  f.provider.setPermissions.mockImplementationOnce(permission.hold);
  const disable = f.access.source(f.tab, f.command(false));
  void disable.catch(() => {});
  try {
    await Promise.race([permission.entered, disable.then(() => { throw Error('Disable did not reach the provider'); })]);
    await f.access.moderation(f.roomId, f.user.id);
    const stopped = f.emit.mock.calls.filter(([event, status]) => event === 'media:source-status'
      && status.source === 'camera' && status.status === 'stopped').at(-1)?.[1] as MediaSourceResult;
    expect(stopped).toMatchObject({ status: 'stopped', revision: expect.any(Number) });
    permission.reject(Error('Simulated late permission failure'));
    expect(await disable).toEqual({ status: 'stopped', revision: stopped.revision });
  } finally {
    permission.release();
    await disable.catch(() => {});
    await f.access.drain();
  }
});
