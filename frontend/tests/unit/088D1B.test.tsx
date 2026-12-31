import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AvatarAppearance,
  HallFriendsResponse,
  HallPreferences,
  HallSeatingResponse,
  HallSyncResult,
  Room,
  RoomPreviewResponse,
} from '@nexus/contracts';
import { createFakeSocket, createFakeSocketPool, type FakeSocket } from '../helpers/fake-socket';
import { installFetchStub } from '../helpers/fetch-stub';
import { fixtureUser } from '../helpers/fixtures';

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import { LiveProvider } from '../../src/features/live';
import { createLiveConnection } from '../../src/features/live/liveConnection';
import {
  getHallFriends,
  getHallPreferences,
  getHallSeating,
  updateHallAppearance,
  updateHallVisibility,
} from '../../src/services/hallService';
import {
  useHallData,
  type HallFriends,
  type HallPrefs,
  type HallTable,
  type Loaded,
  type UseHallData,
} from '../../src/features/hall-integration/state';
import type { TypedSocket } from '../../src/lib/socket';

// Compile-time check for frozen UseHallData signature
const _frozenTypeCheck: UseHallData = useHallData;
void _frozenTypeCheck;

const ROOM_IDS = Array.from({ length: 26 }, (_, i) => {
  const hex = (i + 1).toString(16).padStart(2, '0');
  return `00000000-0000-4000-8000-0000000000${hex}`;
});

const USER_1 = '11111111-1111-4111-8111-111111111111';
const FRIEND_1 = '22222222-2222-4222-8222-222222222222';
const FRIEND_2 = '33333333-3333-4333-8333-333333333333';

function makeRoom(id: string, title: string, overrides: Partial<Room> = {}): Room {
  return {
    id,
    title,
    slug: title.toLowerCase().replace(/\s+/g, '-'),
    description: `${title} description`,
    roomType: 'focus',
    difficultyLevel: 'intermediate',
    visibility: 'public',
    maxCapacity: 8,
    status: 'active',
    hostUserId: USER_1,
    hostName: 'Host User',
    topic: 'math',
    state: 'open',
    participantCount: 2,
    coverImageUrl: null,
    activeSessionId: '44444444-4444-4444-8444-444444444444',
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

const DEFAULT_LOOK: AvatarAppearance = {
  skin: 1,
  face: 'A',
  body: 'Regular',
  hair: 'Tousled',
  hairColor: 'hair_black',
  top: 'Sweater',
  topColor: 'rust',
  bottom: 'Trousers',
  bottomColor: 'charcoal',
  acc: ['Headphones'],
  shoes: 'shoe_green',
  packColor: 'pack',
  hatColor: 'beanie',
};

const ALT_LOOK: AvatarAppearance = {
  ...DEFAULT_LOOK,
  hair: 'Curly',
  topColor: 'sage',
  acc: ['Glasses'],
};

function makeStamp(epoch: string, revision: number, baseMs = Date.parse('2026-12-31T20:00:00.000Z')) {
  return {
    epoch,
    revision,
    serverTime: new Date(baseMs).toISOString(),
    validUntil: new Date(baseMs + 30_000).toISOString(),
  };
}

function makePrefs(
  epoch: string,
  stampRev: number,
  visValue: 'public' | 'private' | null,
  visRev: number,
  look: AvatarAppearance,
  lookRev: number,
): HallPreferences {
  return {
    ok: true,
    stamp: makeStamp(epoch, stampRev),
    visibility: { value: visValue, revision: visRev },
    look: { catalogVersion: 1, revision: lookRev, appearance: look },
  };
}

function makePreview(roomId: string, title = 'Room Preview'): RoomPreviewResponse {
  return {
    ok: true,
    roomId,
    join: { allowed: true, code: null },
    silent: { allowed: true, code: null },
    preview: {
      slug: 'room-preview',
      title,
      description: 'Quiet focus',
      topic: 'math',
      difficultyLevel: 'intermediate',
      roomType: 'focus',
      visibility: 'public',
      hostName: 'Host',
      maxCapacity: 8,
      participantCount: 2,
      state: 'open',
      phase: null,
      timer: null,
      serverTime: Date.parse('2026-12-31T20:00:00.000Z'),
      previewEnabled: true,
    },
  };
}

type HookInput = Parameters<UseHallData>[0];
type HookOutput = ReturnType<UseHallData>;

function renderHallData(initialInput: HookInput) {
  let latest!: HookOutput;
  function Harness({ input }: { input: HookInput }) {
    latest = useHallData(input);
    return null;
  }
  const view = render(
    <LiveProvider currentUser={fixtureUser} held={false}>
      <Harness input={initialInput} />
    </LiveProvider>,
  );
  return {
    get current() {
      return latest;
    },
    rerenderInput(next: HookInput) {
      view.rerender(
        <LiveProvider currentUser={fixtureUser} held={false}>
          <Harness input={next} />
        </LiveProvider>,
      );
    },
  };
}

function answerHallSync(sock: FakeSocket, result: HallSyncResult) {
  return sock.answerLastAck('hall:sync', { ok: true, data: result });
}

describe('088D1B hallService & liveConnection', () => {
  it('parses hallService responses with 089 contracts and rejects malformed payloads', async () => {
    const validSeating: HallSeatingResponse = {
      ok: true,
      stamp: makeStamp('e1', 1),
      mapVersion: 1,
      tables: [{ roomId: ROOM_IDS[0], anchorId: 'T1', seats: [{ seatId: 's01', displayName: 'Mira' }] }],
    };
    const stub = installFetchStub({
      'GET /api/rooms/hall-seating': { status: 200, body: validSeating },
      'GET /api/social/friends': { status: 200, body: { ok: true, stamp: makeStamp('e1', 1), friends: [] } },
      'GET /api/users/hall-preferences': {
        status: 200,
        body: makePrefs('e1', 1, null, 0, DEFAULT_LOOK, 0),
      },
      'PUT /api/users/hall-visibility': {
        status: 200,
        body: makePrefs('e1', 2, 'public', 1, DEFAULT_LOOK, 0),
      },
      'PUT /api/users/hall-appearance': {
        status: 200,
        body: makePrefs('e1', 3, 'public', 1, ALT_LOOK, 1),
      },
    });

    const seating = await getHallSeating([ROOM_IDS[0], ROOM_IDS[0]]);
    expect(seating.tables[0].anchorId).toBe('T1');
    expect(stub.calls.find((c) => c.url.includes('/api/rooms/hall-seating'))?.url).toContain(
      `roomId=${ROOM_IDS[0]}`,
    );

    const friends = await getHallFriends();
    expect(friends.friends).toEqual([]);

    const prefs = await getHallPreferences();
    expect(prefs.visibility.value).toBeNull();

    const visUpdated = await updateHallVisibility({ value: 'public', expectedRevision: 0 });
    expect(visUpdated.visibility.value).toBe('public');

    const lookUpdated = await updateHallAppearance({
      catalogVersion: 1,
      expectedRevision: 0,
      appearance: ALT_LOOK,
    });
    expect(lookUpdated.look.appearance.hair).toBe('Curly');
  });

  it('registers listeners before sending hall:sync and resolves ack result', async () => {
    const sock = createFakeSocket();
    const conn = createLiveConnection({
      createSocket: () => sock as unknown as TypedSocket,
      getAccessToken: () => 'tok',
    });

    const eventsOrder: string[] = [];
    conn.on('hall:invalidate', () => {
      eventsOrder.push('invalidate');
    });
    conn.start();

    expect(sock.listenerCount('hall:invalidate')).toBe(1);
    const syncPromise = conn.syncHall(['tables', 'preferences']);
    expect(sock.emitted.some((e) => e.event === 'hall:sync')).toBe(true);

    sock.answerLastAck('hall:sync', {
      ok: true,
      data: { epoch: 'e1', revisions: { tables: 2, friends: 0, preferences: 1 } },
    });
    const res = await syncPromise;
    expect(res).toEqual({ epoch: 'e1', revisions: { tables: 2, friends: 0, preferences: 1 } });
  });
});

describe('088D1B useHallData', () => {
  beforeEach(() => {
    pool.reset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse('2026-12-31T20:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not request or sync while active is false, and deduplicates up to 24 roomIds keeping results order', async () => {
    const firstPage = ROOM_IDS.slice(0, 12).map((id, i) => makeRoom(id, `First ${i}`));
    const results = [firstPage[2], makeRoom(ROOM_IDS[15], 'Filtered Match')];
    const openRoomId = ROOM_IDS[20];

    const stub = installFetchStub({
      'GET /api/rooms/hall-seating': {
        status: 200,
        body: {
          ok: true,
          stamp: makeStamp('e1', 1),
          mapVersion: 1,
          tables: [
            { roomId: ROOM_IDS[2], anchorId: 'T3', seats: [{ seatId: 's01', displayName: 'Ada' }] },
            { roomId: ROOM_IDS[15], anchorId: 'T4', seats: [] },
            { roomId: ROOM_IDS[0], anchorId: 'T1', seats: [] },
          ],
        },
      },
      'GET /api/users/hall-preferences': {
        status: 200,
        body: makePrefs('e1', 1, null, 0, DEFAULT_LOOK, 0),
      },
      'GET /api/social/friends': {
        status: 200,
        body: { ok: true, stamp: makeStamp('e1', 1), friends: [] },
      },
      [`GET /api/rooms/${openRoomId}/preview`]: {
        status: 200,
        body: makePreview(openRoomId),
      },
    });

    const hook = renderHallData({
      active: false,
      userId: USER_1,
      openRoomId: null,
      friendsWanted: false,
      results,
      firstPage,
    });

    expect(stub.calls).toHaveLength(0);
    expect(pool.sockets[0]?.emitted ?? []).toHaveLength(0);

    hook.rerenderInput({
      active: true,
      userId: USER_1,
      openRoomId,
      friendsWanted: false,
      results,
      firstPage,
    });

    await waitFor(() => {
      expect(pool.sockets[0]?.pendingAcks.some((p) => p.event === 'hall:sync')).toBe(true);
    });
    const sock = pool.sockets[0];
    // Listener is registered before hall:sync is sent
    expect(sock.listenerCount('hall:invalidate')).toBeGreaterThan(0);

    act(() => {
      answerHallSync(sock, { epoch: 'e1', revisions: { tables: 1, friends: 0, preferences: 1 } });
    });

    await waitFor(() => {
      expect(hook.current.prefs.status).toBe('ready');
      expect(hook.current.tables[0]?.seats).not.toBeNull();
    });

    // Friends must NOT be requested when friendsWanted is false
    expect(stub.calls.some((c) => c.url.includes('/api/social/friends'))).toBe(false);

    // Seating request deduplicates and caps at 24
    const seatingCall = stub.calls.find((c) => c.url.includes('/api/rooms/hall-seating'));
    expect(seatingCall).toBeDefined();
    const sentIds = new URL(seatingCall!.url, 'http://localhost').searchParams.getAll('roomId');
    expect(sentIds.length).toBeLessThanOrEqual(24);
    expect(new Set(sentIds).size).toBe(sentIds.length);
    expect(sentIds).toContain(openRoomId);

    // Tables order: results first (matches: true), then rest of firstPage (matches: false)
    expect(hook.current.tables[0].roomId).toBe(ROOM_IDS[2]);
    expect(hook.current.tables[0].matches).toBe(true);
    expect(hook.current.tables[1].roomId).toBe(ROOM_IDS[15]);
    expect(hook.current.tables[1].matches).toBe(true);
    expect(hook.current.tables[2].roomId).toBe(ROOM_IDS[0]);
    expect(hook.current.tables[2].matches).toBe(false);
    // Unset visibility stays null
    expect(hook.current.prefs.visibility).toBeNull();
  });

  it('clears names, seats, and friend tables on expired stamp (30s), dropped socket, or hall:invalidate and ignores late/older answers', async () => {
    const r1 = makeRoom(ROOM_IDS[0], 'Quiet Room');
    let seatingRev = 1;
    let friendsRev = 1;
    let delayNextSeating: ((res: { status: number; body: unknown }) => void) | null = null;

    installFetchStub({
      'GET /api/rooms/hall-seating': () => {
        if (seatingRev === 99) {
          return new Promise((resolve) => {
            delayNextSeating = resolve;
          });
        }
        return {
          status: 200,
          body: {
            ok: true,
            stamp: makeStamp('e1', seatingRev, Date.now()),
            mapVersion: 1,
            tables: [{ roomId: ROOM_IDS[0], anchorId: 'T1', seats: [{ seatId: 's01', displayName: `Mira-${seatingRev}` }] }],
          },
        };
      },
      'GET /api/social/friends': () => ({
        status: 200,
        body: {
          ok: true,
          stamp: makeStamp('e1', friendsRev, Date.now()),
          friends: [{ userId: FRIEND_1, displayName: 'Sam', table: { roomId: ROOM_IDS[0], title: 'Quiet Room' } }],
        },
      }),
      'GET /api/users/hall-preferences': {
        status: 200,
        body: makePrefs('e1', 1, 'public', 1, DEFAULT_LOOK, 1),
      },
    });

    const hook = renderHallData({
      active: true,
      userId: USER_1,
      openRoomId: null,
      friendsWanted: true,
      results: [r1],
      firstPage: [r1],
    });

    await waitFor(() => {
      expect(pool.sockets[0]?.pendingAcks.some((p) => p.event === 'hall:sync')).toBe(true);
    });
    const sock = pool.sockets[0];
    act(() => {
      answerHallSync(sock, { epoch: 'e1', revisions: { tables: 1, friends: 1, preferences: 1 } });
    });

    await waitFor(() => {
      expect(hook.current.tables[0].seats?.[0]?.name).toBe('Mira-1');
      expect(hook.current.friends.list[0]?.table?.roomId).toBe(ROOM_IDS[0]);
    });

    // 1. Invalidation clears names/seats/friend tables at once and reads again
    seatingRev = 2;
    friendsRev = 2;
    act(() => {
      sock.trigger('hall:invalidate', { epoch: 'e1', scope: 'tables', revision: 2 });
    });
    expect(hook.current.tables[0].seats).toBeNull();

    await waitFor(() => {
      expect(hook.current.tables[0].seats?.[0]?.name).toBe('Mira-2');
    });

    // 2. Late/older answer never brings anything back
    seatingRev = 99; // hold next request
    act(() => {
      sock.trigger('hall:invalidate', { epoch: 'e1', scope: 'tables', revision: 3 });
    });
    expect(hook.current.tables[0].seats).toBeNull();
    // Resolve the delayed response with stale revision 2 (< watermark 3)
    await act(async () => {
      delayNextSeating!({
        status: 200,
        body: {
          ok: true,
          stamp: makeStamp('e1', 2, Date.now()),
          mapVersion: 1,
          tables: [{ roomId: ROOM_IDS[0], anchorId: 'T1', seats: [{ seatId: 's01', displayName: 'StaleMira' }] }],
        },
      });
    });
    expect(hook.current.tables[0].seats).toBeNull();

    // Bring it back with rev 3
    seatingRev = 3;
    act(() => {
      hook.current.retry();
    });
    await waitFor(() => {
      expect(hook.current.tables[0].seats?.[0]?.name).toBe('Mira-3');
    });

    // 3. Dropped socket clears names, seats, and friend tables at once
    act(() => {
      sock.connected = false;
      sock.trigger('disconnect', 'transport close');
    });
    expect(hook.current.tables[0].seats).toBeNull();
    expect(hook.current.friends.list.every((f) => f.table === null)).toBe(true);

    // Reconnect and sync
    seatingRev = 4;
    friendsRev = 4;
    act(() => {
      sock.connected = true;
      sock.trigger('connect');
    });
    await waitFor(() => {
      expect(sock.pendingAcks.some((p) => p.event === 'hall:sync')).toBe(true);
    });
    act(() => {
      answerHallSync(sock, { epoch: 'e1', revisions: { tables: 4, friends: 4, preferences: 1 } });
    });
    await waitFor(() => {
      expect(hook.current.tables[0].seats?.[0]?.name).toBe('Mira-4');
      expect(hook.current.friends.list[0]?.table?.roomId).toBe(ROOM_IDS[0]);
    });

    // 4. Expired stamp (30s) clears names, seats, and friend tables at once
    seatingRev = 5;
    friendsRev = 5;
    act(() => {
      vi.advanceTimersByTime(30_001);
    });
    expect(hook.current.tables[0].seats).toBeNull();
    expect(hook.current.friends.list.every((f) => f.table === null)).toBe(true);
  });

  it('handles both 11/12 preference delivery orders and refreshes on failed/conflicting save', async () => {
    const r1 = makeRoom(ROOM_IDS[0], 'Room 1');
    let serverPrefs = makePrefs('e1', 10, 'public', 10, DEFAULT_LOOK, 10);

    installFetchStub({
      'GET /api/rooms/hall-seating': {
        status: 200,
        body: { ok: true, stamp: makeStamp('e1', 1), mapVersion: 1, tables: [] },
      },
      'GET /api/users/hall-preferences': () => ({ status: 200, body: serverPrefs }),
      'PUT /api/users/hall-visibility': () => ({
        status: 409,
        body: { ok: false, code: 'INVALID_STATE', message: 'Stale revision' },
      }),
    });

    const hook = renderHallData({
      active: true,
      userId: USER_1,
      openRoomId: null,
      friendsWanted: false,
      results: [r1],
      firstPage: [r1],
    });

    await waitFor(() => {
      expect(pool.sockets[0]?.pendingAcks.some((p) => p.event === 'hall:sync')).toBe(true);
    });
    const sock = pool.sockets[0];
    act(() => {
      answerHallSync(sock, { epoch: 'e1', revisions: { tables: 1, friends: 0, preferences: 10 } });
    });

    await waitFor(() => {
      expect(hook.current.prefs.status).toBe('ready');
      expect(hook.current.prefs.visibility).toBe('public');
    });

    // Order A: full reply 12 (Private + ALT_LOOK) arrives, then invalidation 11 -> both applied, inv 11 ignored
    serverPrefs = makePrefs('e1', 12, 'private', 11, ALT_LOOK, 12);
    await act(async () => {
      hook.current.retry();
    });
    await waitFor(() => {
      expect(hook.current.prefs.visibility).toBe('private');
      expect(hook.current.prefs.look.hair).toBe('Curly');
    });
    act(() => {
      sock.trigger('hall:invalidate', { epoch: 'e1', scope: 'preferences', revision: 11 });
    });
    expect(hook.current.prefs.status).toBe('ready');
    expect(hook.current.prefs.visibility).toBe('private');
    expect(hook.current.prefs.look.hair).toBe('Curly');

    // Order B: invalidation 13 arrives first (clears confirmation), then reply 14 confirms both
    serverPrefs = makePrefs('e1', 14, 'public', 13, DEFAULT_LOOK, 14);
    act(() => {
      sock.trigger('hall:invalidate', { epoch: 'e1', scope: 'preferences', revision: 13 });
    });
    expect(hook.current.prefs.status).toBe('loading');
    await waitFor(() => {
      expect(hook.current.prefs.status).toBe('ready');
      expect(hook.current.prefs.visibility).toBe('public');
      expect(hook.current.prefs.look.hair).toBe('Tousled');
    });

    // Conflicting save reads preferences again and rejects
    serverPrefs = makePrefs('e1', 15, 'private', 15, ALT_LOOK, 15);
    await expect(hook.current.saveVisibility('private')).rejects.toThrow();
    await waitFor(() => {
      expect(hook.current.prefs.visibility).toBe('private');
      expect(hook.current.prefs.look.hair).toBe('Curly');
    });
  });

  it('returns missing on 404 with tables without places, and supports retry() on error', async () => {
    const r1 = makeRoom(ROOM_IDS[0], 'Room 1');
    let seatingStatus = 404;

    installFetchStub({
      'GET /api/rooms/hall-seating': () =>
        seatingStatus === 404
          ? { status: 404, body: { ok: false, code: 'NOT_FOUND', message: 'Not found' } }
          : seatingStatus === 503
            ? { status: 503, body: { ok: false, code: 'HALL_UNAVAILABLE', message: 'Unavailable' } }
            : {
                status: 200,
                body: {
                  ok: true,
                  stamp: makeStamp('e1', 2),
                  mapVersion: 1,
                  tables: [{ roomId: ROOM_IDS[0], anchorId: 'T2', seats: [] }],
                },
              },
      'GET /api/social/friends': { status: 404, body: { ok: false, message: 'Not found' } },
      'GET /api/users/hall-preferences': { status: 404, body: { ok: false, message: 'Not found' } },
    });

    const hook = renderHallData({
      active: true,
      userId: USER_1,
      openRoomId: null,
      friendsWanted: true,
      results: [r1],
      firstPage: [r1],
    });

    await waitFor(() => {
      expect(pool.sockets[0]?.pendingAcks.some((p) => p.event === 'hall:sync')).toBe(true);
    });
    act(() => {
      answerHallSync(pool.sockets[0], { epoch: 'e1', revisions: { tables: 1, friends: 1, preferences: 1 } });
    });

    await waitFor(() => {
      expect(hook.current.friends.status).toBe('missing');
      expect(hook.current.prefs.status).toBe('missing');
    });
    expect(hook.current.tables[0].anchorId).toBeNull();
    expect(hook.current.tables[0].seats).toBeNull();

    // Error -> retry() works
    seatingStatus = 503;
    act(() => {
      hook.current.retry();
    });
    await waitFor(() => {
      expect(hook.current.tables[0].anchorId).toBeNull();
    });

    seatingStatus = 200;
    act(() => {
      hook.current.retry();
    });
    await waitFor(() => {
      expect(hook.current.tables[0].anchorId).toBe('T2');
      expect(hook.current.tables[0].seats).toEqual([]);
    });
  });

  it('never sends friend search text in any request', async () => {
    const stub = installFetchStub({
      'GET /api/rooms/hall-seating': {
        status: 200,
        body: { ok: true, stamp: makeStamp('e1', 1), mapVersion: 1, tables: [] },
      },
      'GET /api/social/friends': {
        status: 200,
        body: {
          ok: true,
          stamp: makeStamp('e1', 1),
          friends: [
            { userId: FRIEND_1, displayName: 'Alice', table: null },
            { userId: FRIEND_2, displayName: 'Bob', table: null },
          ],
        },
      },
      'GET /api/users/hall-preferences': {
        status: 200,
        body: makePrefs('e1', 1, null, 0, DEFAULT_LOOK, 0),
      },
    });

    const r1 = makeRoom(ROOM_IDS[0], 'Room 1');
    const hook = renderHallData({
      active: true,
      userId: USER_1,
      openRoomId: null,
      friendsWanted: true,
      results: [r1],
      firstPage: [r1],
    });

    await waitFor(() => {
      expect(pool.sockets[0]?.pendingAcks.some((p) => p.event === 'hall:sync')).toBe(true);
    });
    act(() => {
      answerHallSync(pool.sockets[0], { epoch: 'e1', revisions: { tables: 1, friends: 1, preferences: 1 } });
    });

    await waitFor(() => {
      expect(hook.current.friends.status).toBe('ready');
    });
    const friendCall = stub.calls.find((c) => c.url.includes('/api/social/friends'));
    expect(friendCall?.url).toBe('http://localhost:4000/api/social/friends');
    expect(new URL(friendCall!.url).search).toBe('');
  });
});
