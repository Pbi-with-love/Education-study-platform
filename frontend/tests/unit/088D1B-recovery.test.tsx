import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AvatarAppearance,
  HallPreferences,
  HallSyncResult,
  Room,
} from '@nexus/contracts';
import { createFakeSocketPool, type FakeSocket } from '../helpers/fake-socket';
import { installFetchStub } from '../helpers/fetch-stub';
import { fixtureUser } from '../helpers/fixtures';

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import { LiveProvider } from '../../src/features/live';
import {
  useHallData,
  type UseHallData,
} from '../../src/features/hall-integration/state';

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


const room = makeRoom(ROOM_IDS[0], 'Room 1');
const base = { active: true, userId: USER_1, openRoomId: null, friendsWanted: true, results: [room], firstPage: [room] };
const sync = { epoch: 'e1', revisions: { tables: 1, friends: 1, preferences: 1 } };

function routes(over: { seating?: () => unknown; friendsRev?: number; prefs404?: boolean } = {}) {
  return installFetchStub({
    'GET /api/rooms/hall-seating?*': (over.seating as never) ?? (() => seatingOk('e1')),
    'GET /api/social/friends': () => ({
      status: 200,
      body: { ok: true, stamp: makeStamp('e1', over.friendsRev ?? 1, Date.now()), friends: [{ userId: FRIEND_1, displayName: 'Sam', table: null }] },
    }),
    'GET /api/users/hall-preferences': over.prefs404
      ? { status: 404, body: { ok: false } }
      : () => ({ status: 200, body: makePrefs('e1', 1, 'public', 1, DEFAULT_LOOK, 1) }),
  });
}
function seatingOk(epoch: string) {
  return {
    status: 200,
    body: { ok: true, stamp: makeStamp(epoch, 1, Date.now()), mapVersion: 2, tables: [{ roomId: ROOM_IDS[0], anchorId: 'L1', seats: [{ seatId: 's01', displayName: 'Mira' }] }] },
  };
}
const syncs = () => pool.all[0].emitted.filter((e) => e.event === 'hall:sync');
async function synced() {
  await waitFor(() => expect(syncs().length).toBeGreaterThan(0));
  act(() => { answerHallSync(pool.all[0], sync); });
}

describe('088D1B recovery', () => {
  beforeEach(() => {
    pool.reset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(Date.parse('2026-12-31T20:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('sends one sync on mount when friends are wanted', async () => {
    routes();
    renderHallData(base);
    await synced();
    expect(syncs()).toHaveLength(1);
  });

  it('counts request time against the 30 s stamp', async () => {
    let release!: () => void;
    routes({ seating: () => { const res = seatingOk('e1'); return new Promise((r) => { release = () => r(res); }); } });
    const hook = renderHallData(base);
    await synced();
    await waitFor(() => expect(release).toBeDefined());
    act(() => { vi.advanceTimersByTime(31_000); });
    await act(async () => { release(); });
    expect(hook.current.tables[0].seats).toBeNull();
  });

  it('syncs again when a read answers with a new epoch', async () => {
    let epoch = 'e1';
    routes({ seating: () => seatingOk(epoch) });
    const hook = renderHallData(base);
    await synced();
    await waitFor(() => expect(hook.current.tables[0].seats).not.toBeNull());
    epoch = 'e2';
    act(() => { hook.current.retry(); });
    await waitFor(() => expect(syncs().length).toBe(2));
    expect(hook.current.tables[0].seats).toBeNull();
  });

  it('turns an unanswered sync into error, and retry() syncs again', async () => {
    routes();
    const hook = renderHallData(base);
    await waitFor(() => expect(syncs().length).toBe(1));
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
    expect(hook.current.prefs.status).toBe('error');
    expect(hook.current.friends.status).toBe('error');
    act(() => { hook.current.retry(); });
    expect(syncs()).toHaveLength(2);
  });

  it('gives missing when an unanswered sync meets a backend without the hall', async () => {
    routes({ prefs404: true });
    const hook = renderHallData(base);
    await waitFor(() => expect(syncs().length).toBe(1));
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
    expect(hook.current.prefs.status).toBe('missing');
    expect(hook.current.friends.status).toBe('missing');
    expect(hook.current.tables[0].anchorId).toBeNull();
  });

  it('does not stay loading when an answer is older than the watermark', async () => {
    routes({ friendsRev: 0 });
    const hook = renderHallData(base);
    await synced();
    await waitFor(() => expect(hook.current.friends.status).toBe('error'));
  });

  it('reads tables again 30 s after a failed read', async () => {
    let fail = true;
    routes({ seating: () => (fail ? { status: 503, body: { ok: false } } : seatingOk('e1')) });
    const hook = renderHallData(base);
    await synced();
    await waitFor(() => expect(hook.current.prefs.status).toBe('ready'));
    fail = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(30_001); });
    await waitFor(() => expect(hook.current.tables[0].seats).not.toBeNull());
  });

  it('keeps nothing of the previous account', async () => {
    routes();
    const hook = renderHallData(base);
    await synced();
    await waitFor(() => expect(hook.current.friends.list).toHaveLength(1));
    hook.rerenderInput({ ...base, userId: FRIEND_2 });
    expect(hook.current.friends.list).toEqual([]);
    expect(hook.current.tables[0].anchorId).toBeNull();
    expect(hook.current.prefs.visibility).toBeNull();
  });

  // A replacement read that never answers must not keep old names on screen.
  function hanging(answer: () => { status: number; body: unknown }) {
    const held: (() => void)[] = [];
    let hang = false;
    return {
      held,
      hang: () => { hang = true; },
      route: () => (hang ? new Promise<{ status: number; body: unknown }>((r) => held.push(() => r(answer()))) : answer()),
    };
  }
  const signals = (stub: ReturnType<typeof installFetchStub>, path: string) =>
    stub.fetchMock.mock.calls.filter(([url]) => String(url).includes(path)).map(([, init]) => init!.signal!);

  it('drops names at the 30 s boundary while a replacement table read hangs', async () => {
    let name = 'Mira';
    const seating = hanging(() => {
      const res = seatingOk('e1');
      res.body.tables[0].seats[0].displayName = name;
      return res;
    });
    const stub = routes({ seating: seating.route });
    const hook = renderHallData(base);
    await synced();
    await waitFor(() => expect(hook.current.tables[0].seats?.[0]?.name).toBe('Mira'));

    seating.hang();
    act(() => { hook.current.retry(); });
    await waitFor(() => expect(seating.held).toHaveLength(1));
    const hung = signals(stub, 'hall-seating')[1];
    expect(hung.aborted).toBe(false);
    expect(hook.current.tables[0].seats?.[0]?.name).toBe('Mira');

    await act(async () => { await vi.advanceTimersByTimeAsync(30_001); });
    expect(hook.current.tables[0].seats).toBeNull();
    expect(hung.aborted).toBe(true);

    // The read started by the expiry settles later and is shown; the hung one stays void.
    await waitFor(() => expect(seating.held).toHaveLength(2));
    name = 'Nam';
    await act(async () => { seating.held[1](); });
    await waitFor(() => expect(hook.current.tables[0].seats?.[0]?.name).toBe('Nam'));
    name = 'Old';
    await act(async () => { seating.held[0](); });
    expect(hook.current.tables[0].seats?.[0]?.name).toBe('Nam');
  });

  it('drops friend tables at the 30 s boundary while a replacement friends read hangs', async () => {
    const friends = hanging(() => ({
      status: 200,
      body: {
        ok: true,
        stamp: makeStamp('e1', 1, Date.now()),
        friends: [{ userId: FRIEND_1, displayName: 'Sam', table: { roomId: ROOM_IDS[0], title: 'Room 1' } }],
      },
    }));
    const stub = installFetchStub({
      'GET /api/rooms/hall-seating?*': () => seatingOk('e1'),
      'GET /api/social/friends': friends.route,
      'GET /api/users/hall-preferences': () => ({ status: 200, body: makePrefs('e1', 1, 'public', 1, DEFAULT_LOOK, 1) }),
    });
    const hook = renderHallData(base);
    await synced();
    await waitFor(() => expect(hook.current.friends.list[0]?.table).not.toBeNull());

    friends.hang();
    // Reopening the Friends panel reads again.
    hook.rerenderInput({ ...base, friendsWanted: false });
    hook.rerenderInput(base);
    await waitFor(() => expect(friends.held).toHaveLength(1));
    const hung = signals(stub, '/api/social/friends')[1];

    await act(async () => { await vi.advanceTimersByTimeAsync(30_001); });
    expect(hook.current.friends.list[0].table).toBeNull();
    expect(hung.aborted).toBe(true);
  });

  it('unsubscribes once when the hall closes', async () => {
    routes();
    const hook = renderHallData(base);
    await synced();
    hook.rerenderInput({ ...base, active: false });
    expect(syncs().map((e) => e.args[0])).toEqual([
      { scopes: ['tables', 'friends', 'preferences'] },
      { scopes: [] },
    ]);
  });
});
