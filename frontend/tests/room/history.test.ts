import { describe, expect, it } from 'vitest';
import type { RoomSnapshot } from '@nexus/contracts';
import {
  insertSent,
  mergeOlder,
  reaches,
  replaceBefore,
} from '../../src/features/room/state/history';
import {
  initialRoomState,
  roomReducer,
  type RoomMessage,
  type RoomState,
} from '../../src/features/room/state/roomReducer';
import { fixturePublicRoom, fixtureSnapshot, fixtureUser } from '../helpers/fixtures';

const ME = fixtureUser.id;

function makeMsg(
  id: string,
  createdAt: string,
  overrides: Partial<RoomMessage> = {},
): RoomMessage {
  return {
    id,
    questionId: null,
    body: `Body ${id}`,
    messageType: 'text',
    createdAt,
    senderUserId: 'user-2',
    senderName: 'Maya Chen',
    senderAvatarUrl: null,
    reactions: [],
    ...overrides,
  };
}

function makeRange(prefix: string, count: number, startMs: number, stepMs = 1000): RoomMessage[] {
  return Array.from({ length: count }, (_, i) =>
    makeMsg(`${prefix}-${i + 1}`, new Date(startMs + i * stepMs).toISOString()),
  );
}

function makeLiveState(messages: RoomMessage[]): RoomState {
  const started = roomReducer(initialRoomState, {
    type: 'STAY_START',
    room: fixturePublicRoom,
    sessionId: 'session-1',
    myUserId: ME,
    isLurking: false,
  });
  const snap: RoomSnapshot = {
    ...fixtureSnapshot,
    messages,
  };
  return roomReducer(started, {
    type: 'SNAPSHOT_APPLIED',
    snapshot: snap,
    receivedAt: 1_700_000_000_000,
  });
}

describe('Spec 027b: history pure functions', () => {
  describe('mergeOlder', () => {
    it.each([
      {
        name: 'prepends page in server order without sorting',
        existing: [makeMsg('m3', '2026-12-20T10:03:00.000Z')],
        page: [
          makeMsg('m2', '2026-12-20T10:02:00.000Z'),
          makeMsg('m1', '2026-12-20T10:01:00.000Z'),
        ],
        expectedIds: ['m2', 'm1', 'm3'],
      },
      {
        name: 'skips overlapping ids and keeps live version',
        existing: [
          makeMsg('m2', '2026-12-20T10:02:00.000Z', {
            body: 'live-v',
            reactions: [{ reaction: '👍', userId: ME, username: 'alexrivera' }],
          }),
          makeMsg('m3', '2026-12-20T10:03:00.000Z'),
        ],
        page: [
          makeMsg('m1', '2026-12-20T10:01:00.000Z'),
          makeMsg('m2', '2026-12-20T10:02:00.000Z', { body: 'stale-v', reactions: [] }),
        ],
        expectedIds: ['m1', 'm2', 'm3'],
        checkLive: true,
      },
      {
        name: 'preserves server order for identical createdAt',
        existing: [makeMsg('m3', '2026-12-20T10:00:00.000Z')],
        page: [
          makeMsg('m1', '2026-12-20T10:00:00.000Z'),
          makeMsg('m2', '2026-12-20T10:00:00.000Z'),
        ],
        expectedIds: ['m1', 'm2', 'm3'],
      },
      {
        name: 'empty page returns existing unchanged',
        existing: [makeMsg('m1', '2026-12-20T10:01:00.000Z')],
        page: [],
        expectedIds: ['m1'],
      },
    ])('$name', ({ existing, page, expectedIds, checkLive }) => {
      const merged = mergeOlder(existing, page);
      expect(merged.map((m) => m.id)).toEqual(expectedIds);
      if (checkLive) {
        const m2 = merged.find((m) => m.id === 'm2');
        expect(m2?.body).toBe('live-v');
        expect(m2?.reactions).toHaveLength(1);
      }
    });
  });

  describe('insertSent', () => {
    const base = [
      makeMsg('m1', '2026-12-20T10:01:00.000Z'),
      makeMsg('m2', '2026-12-20T10:02:00.000Z'),
      makeMsg('m3', '2026-12-20T10:04:00.000Z'),
    ];

    it.each([
      {
        name: 'known id is a no-op',
        msg: makeMsg('m2', '2026-12-20T10:02:00.000Z'),
        hasOlder: false,
        expectedIds: ['m1', 'm2', 'm3'],
      },
      {
        name: 'newest goes at the end',
        msg: makeMsg('m4', '2026-12-20T10:05:00.000Z'),
        hasOlder: true,
        expectedIds: ['m1', 'm2', 'm3', 'm4'],
      },
      {
        name: 'in the middle goes by createdAt',
        msg: makeMsg('m2b', '2026-12-20T10:03:00.000Z'),
        hasOlder: true,
        expectedIds: ['m1', 'm2', 'm2b', 'm3'],
      },
      {
        name: 'same createdAt goes after messages of the same time',
        msg: makeMsg('m2-same', '2026-12-20T10:02:00.000Z'),
        hasOlder: true,
        expectedIds: ['m1', 'm2', 'm2-same', 'm3'],
      },
      {
        name: 'older than the list is skipped when hasOlder is true',
        msg: makeMsg('m0', '2026-12-20T10:00:00.000Z'),
        hasOlder: true,
        expectedIds: ['m1', 'm2', 'm3'],
      },
      {
        name: 'older than the list is prepended when hasOlder is false',
        msg: makeMsg('m0', '2026-12-20T10:00:00.000Z'),
        hasOlder: false,
        expectedIds: ['m0', 'm1', 'm2', 'm3'],
      },
    ])('$name', ({ msg, hasOlder, expectedIds }) => {
      expect(insertSent(base, msg, hasOlder).map((m) => m.id)).toEqual(expectedIds);
    });
  });

  describe('reaches', () => {
    const held = makeMsg('held-1', '2026-12-20T10:05:00.000Z');
    it.each([
      {
        name: 'true when page contains held id',
        page: [makeMsg('held-1', '2026-12-20T10:05:00.000Z'), makeMsg('m2', '2026-12-20T10:06:00.000Z')],
        expected: true,
      },
      {
        name: 'true when page starts before held createdAt (held was deleted)',
        page: [makeMsg('m0', '2026-12-20T10:04:00.000Z'), makeMsg('m2', '2026-12-20T10:06:00.000Z')],
        expected: true,
      },
      {
        name: 'false when page is all newer than held',
        page: [makeMsg('m2', '2026-12-20T10:06:00.000Z')],
        expected: false,
      },
      {
        name: 'false when page starts at the same timestamp without the held id',
        page: [makeMsg('m2', '2026-12-20T10:05:00.000Z')],
        expected: false,
      },
      {
        name: 'false for empty page',
        page: [],
        expected: false,
      },
    ])('$name', ({ page, expected }) => {
      expect(reaches(page, held)).toBe(expected);
    });
  });

  describe('replaceBefore', () => {
    it('replaces everything before snapshotFirstId with walked pages while keeping live suffix', () => {
      const messages = [
        makeMsg('deleted-old', '2026-12-20T10:00:00.000Z'),
        makeMsg('snap-1', '2026-12-20T10:05:00.000Z'),
        makeMsg('live-1', '2026-12-20T10:06:00.000Z'),
      ];
      const walked = [
        makeMsg('p-1', '2026-12-20T10:01:00.000Z'),
        makeMsg('p-2', '2026-12-20T10:02:00.000Z'),
      ];
      const res = replaceBefore(messages, 'snap-1', walked);
      expect(res.map((m) => m.id)).toEqual(['p-1', 'p-2', 'snap-1', 'live-1']);
    });
  });
});

describe('Spec 027b: history reducer behavior', () => {
  const T0 = Date.parse('2026-12-20T10:00:00.000Z');

  it('first snapshot with 49 messages sets hasOlder=false; with 50 sets hasOlder=true', () => {
    const s49 = makeLiveState(makeRange('m', 49, T0));
    expect(s49.hasOlder).toBe(false);

    const s50 = makeLiveState(makeRange('m', 50, T0));
    expect(s50.hasOlder).toBe(true);
  });

  it('OLDER_LOAD_OK prepends page, updates hasOlder, and ignores result for another before id', () => {
    let s = makeLiveState(makeRange('m', 50, T0 + 100_000));
    const firstId = s.messages[0].id;
    s = roomReducer(s, { type: 'OLDER_LOAD_START', before: firstId });
    expect(s.older).toEqual({ status: 'loading', before: firstId });

    // Stale/wrong before id is ignored
    const wrongBefore = roomReducer(s, {
      type: 'OLDER_LOAD_OK',
      before: 'other-id',
      messages: [makeMsg('stale', new Date(T0).toISOString())],
      hasMore: false,
    });
    expect(wrongBefore).toBe(s);

    // Valid page with hasMore=false (last page)
    const olderPage = [makeMsg('old-1', new Date(T0).toISOString())];
    s = roomReducer(s, {
      type: 'OLDER_LOAD_OK',
      before: firstId,
      messages: olderPage,
      hasMore: false,
    });
    expect(s.messages[0].id).toBe('old-1');
    expect(s.messages).toHaveLength(51);
    expect(s.hasOlder).toBe(false);
    expect(s.older).toEqual({ status: 'idle', before: null });
  });

  it('snapshot after drop: <50 replaces list; 50 with overlap keeps held until walk; 50 without overlap replaces list and sets missedSince', () => {
    // 1. < 50 replaces list
    let s = makeLiveState(makeRange('held', 5, T0));
    s = roomReducer(s, { type: 'CONNECTION_DROPPED' });
    const snap49 = makeRange('snap', 49, T0 + 100_000);
    s = roomReducer(s, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, messages: snap49 },
      receivedAt: T0 + 200_000,
    });
    expect(s.messages.map((m) => m.id)).toEqual(snap49.map((m) => m.id));
    expect(s.hasOlder).toBe(false);
    expect(s.missedSince).toBeNull();

    // 2. 50 with overlap keeps held before overlap until walk completes
    const heldWithOverlap = makeRange('m', 60, T0);
    let sOverlap = makeLiveState(heldWithOverlap);
    sOverlap = roomReducer(sOverlap, { type: 'CONNECTION_DROPPED' });
    const snapOverlap = heldWithOverlap.slice(10, 60); // 50 msgs overlapping at m-11..m-60
    sOverlap = roomReducer(sOverlap, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, messages: snapOverlap },
      receivedAt: T0 + 200_000,
    });
    expect(sOverlap.messages).toHaveLength(60);
    expect(sOverlap.messages[0].id).toBe('m-1');
    expect(sOverlap.missedSince).toBeNull();

    // 3. 50 without overlap shows snapshot only and sets missedSince to newest held createdAt
    const heldOld = makeRange('old', 10, T0);
    let sGap = makeLiveState(heldOld);
    sGap = roomReducer(sGap, { type: 'CONNECTION_DROPPED' });
    const snap50 = makeRange('new', 50, T0 + 500_000);
    sGap = roomReducer(sGap, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, messages: snap50 },
      receivedAt: T0 + 600_000,
    });
    expect(sGap.messages).toHaveLength(50);
    expect(sGap.messages[0].id).toBe('new-1');
    expect(sGap.missedSince).toBe(heldOld[9].createdAt);

    // Second drop keeps older missedSince
    sGap = roomReducer(sGap, { type: 'CONNECTION_DROPPED' });
    const snap50b = makeRange('newer', 50, T0 + 900_000);
    sGap = roomReducer(sGap, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, messages: snap50b },
      receivedAt: T0 + 1_000_000,
    });
    expect(sGap.missedSince).toBe(heldOld[9].createdAt);

    // Loading a page that reaches missedSince clears it
    sGap = roomReducer(sGap, { type: 'OLDER_LOAD_START', before: 'newer-1' });
    sGap = roomReducer(sGap, {
      type: 'OLDER_LOAD_OK',
      before: 'newer-1',
      messages: [makeMsg('bridge', heldOld[9].createdAt)],
      hasMore: true,
    });
    expect(sGap.missedSince).toBeNull();
  });

  it('RETURN_WALK_DONE replaces before snapshot after 1 page, 5 pages, failure on page 1 or 3, drops deleted held, and keeps live messages during walk', () => {
    const held = makeRange('held', 60, T0);
    let s = makeLiveState(held);
    s = roomReducer(s, { type: 'CONNECTION_DROPPED' });
    const snap = held.slice(10, 60); // 50 messages: held-11..held-60
    s = roomReducer(s, {
      type: 'SNAPSHOT_APPLIED',
      snapshot: { ...fixtureSnapshot, messages: snap },
      receivedAt: T0 + 100_000,
    });

    // Live message arrives during walk
    const liveMsg = {
      ...makeMsg('live-during-walk', new Date(T0 + 99_000).toISOString()),
      roomId: fixturePublicRoom.id,
      sessionId: 'session-1',
      messageType: 'text' as const,
      clientMessageId: null,
    };
    s = roomReducer(s, { type: 'EVENT_CHAT_NEW', payload: liveMsg });

    // Walk returns 1 page missing held-1 (oldest held deleted) and held-5 (deleted while away)
    const walked1 = held.slice(1, 10).filter((m) => m.id !== 'held-5');
    const after1 = roomReducer(s, {
      type: 'RETURN_WALK_DONE',
      snapshotFirstId: 'held-11',
      pages: walked1,
      hasMore: false,
      failed: false,
    });
    expect(after1.messages.some((m) => m.id === 'held-1')).toBe(false);
    expect(after1.messages.some((m) => m.id === 'held-5')).toBe(false);
    expect(after1.messages[after1.messages.length - 1].id).toBe('live-during-walk');
    expect(after1.hasOlder).toBe(false);

    // Failure on page 1 drops pre-snapshot held messages and marks older failed
    const afterFail1 = roomReducer(s, {
      type: 'RETURN_WALK_DONE',
      snapshotFirstId: 'held-11',
      pages: [],
      hasMore: true,
      failed: true,
    });
    expect(afterFail1.messages[0].id).toBe('held-11');
    expect(afterFail1.messages[afterFail1.messages.length - 1].id).toBe('live-during-walk');
    expect(afterFail1.older.status).toBe('failed');
    expect(afterFail1.hasOlder).toBe(true);

    // Failure on page 3 keeps pages 1-2, drops older unconfirmed held, marks older failed
    const pages12 = makeRange('walk', 100, T0 + 1000);
    const afterFail3 = roomReducer(s, {
      type: 'RETURN_WALK_DONE',
      snapshotFirstId: 'held-11',
      pages: pages12,
      hasMore: true,
      failed: true,
    });
    expect(afterFail3.messages[0].id).toBe('walk-1');
    expect(afterFail3.messages.some((m) => m.id === 'held-1')).toBe(false);
    expect(afterFail3.older.status).toBe('failed');
    expect(afterFail3.hasOlder).toBe(true);

    // 5 pages cap keeps 250 walked + 50 snapshot + 1 live, hasOlder=true
    const pages5 = makeRange('p5', 250, T0 + 1000);
    const after5 = roomReducer(s, {
      type: 'RETURN_WALK_DONE',
      snapshotFirstId: 'held-11',
      pages: pages5,
      hasMore: true,
      failed: false,
    });
    expect(after5.messages).toHaveLength(301);
    expect(after5.hasOlder).toBe(true);
    expect(after5.older.status).toBe('idle');
  });
});
