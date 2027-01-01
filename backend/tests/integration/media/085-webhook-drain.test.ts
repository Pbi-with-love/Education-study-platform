import { setImmediate } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';
import type { Database } from '../../../src/platform/db.ts';
import type { RoomSocket } from '../../../src/platform/socket.ts';
import { createMediaAccess, type createMediaRepository, type MediaProvider } from '../../../src/modules/media/index.ts';

function gate() {
  const entered = Promise.withResolvers<void>();
  const outcome = Promise.withResolvers<void>();
  return {
    entered: entered.promise,
    release: outcome.resolve,
    async hold() {
      entered.resolve();
      await outcome.promise;
    },
  };
}

test('drain waits for deletion and repository cleanup started by a queued room check', async () => {
  const roomId = crypto.randomUUID();
  const sessionId = crypto.randomUUID();
  const removed = Promise.withResolvers<void>();
  const emit = (event: string, notice: { pending: boolean }) => {
    if (event === 'media:revoked' && !notice.pending) removed.resolve();
  };
  const tab = {
    connected: true, emit, data: { user: { id: crypto.randomUUID() }, roomId, sessionId, ready: true, roomVisit: {} },
  } as unknown as RoomSocket;
  const firstCheck = gate();
  const deletion = gate();
  const forgetting = gate();
  const rooms = new Set<string>();
  const provider = {
    async createRoom(room) { rooms.add(room); },
    async issueJoinCredential({ room }) {
      return { url: 'ws://127.0.0.1:7880', token: room, expiresAt: new Date(60_000).toISOString() };
    },
    async setPermissions() {},
    listParticipants: vi.fn<MediaProvider['listParticipants']>(async () => []),
    async removeParticipant() {},
    async deleteRoom(room) {
      await deletion.hold();
      rooms.delete(room);
    },
    async roomExists(room) { return rooms.has(room); },
  } satisfies MediaProvider;
  let epoch = 0;
  const tx: Database = { query: vi.fn() };
  const methods = {
    advance: async () => ++epoch,
    names: async () => [],
    pending: async () => false,
    pendingParticipants: async () => false,
    pendingPreview: async () => false,
    retiringRooms: async () => [],
    reserve: async () => {},
    reserveParticipants: async () => {},
    mark: async () => {},
    markParticipants: async () => {},
    forgetParticipants: async () => {},
    forget: vi.fn(async (_rooms: string[]) => forgetting.hold()),
  } satisfies Omit<ReturnType<typeof createMediaRepository>, 'transaction' | 'within'>;
  const repo: ReturnType<typeof createMediaRepository> = {
    ...methods,
    within: () => methods,
    transaction: work => work(methods, tx),
  };
  const access = createMediaAccess({
    repo, provider, checkAccess: async () => ({ sessionId, role: 'watch', revision: 1 }),
    previewConfirmed: () => {}, recipients: () => [], now: () => 0, newId: () => crypto.randomUUID(),
  });
  const { token: room } = await access.join(tab, { roomId, requestId: crypto.randomUUID() });
  provider.listParticipants
    .mockImplementationOnce(async () => { await firstCheck.hold(); return []; })
    .mockResolvedValueOnce([]) // Confirm the departing tab's participant removal.
    .mockRejectedValueOnce(Error('Second room check failed'));

  access.checkRoom(room);
  let draining: Promise<void> | undefined;
  let drained = false;
  try {
    await firstCheck.entered;
    access.onTabLeft(tab);
    await removed.promise;
    access.checkRoom(room);
    draining = access.drain().then(() => { drained = true; });
    firstCheck.release();

    await deletion.entered;
    await setImmediate();
    expect(drained, 'drain completed while provider deletion was blocked').toBe(false);

    deletion.release();
    await forgetting.entered;
    expect(methods.forget).toHaveBeenCalledWith([room]);
    await setImmediate();
    expect(drained, 'drain completed while repository cleanup was blocked').toBe(false);

    forgetting.release();
    await draining;
    expect(rooms.has(room)).toBe(false);
  } finally {
    firstCheck.release();
    deletion.release();
    forgetting.release();
    await draining;
    await access.drain();
  }
});
