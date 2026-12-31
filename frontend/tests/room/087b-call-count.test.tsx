import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaCallCount, MediaState, RoomSnapshot } from '@nexus/contracts';
import type {
  LiveKitConnectionKind,
  MediaLocalPermissions,
  MediaRemoteTrackPublication,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import { setAccessToken } from '../../src/lib/http';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureOnboarding,
  fixtureOtherLiveParticipant,
  fixturePreview,
  fixturePublicRoom,
  fixtureSkillTree,
  fixtureSnapshot,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

class FakeLiveKitConnection implements MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  canPlaybackAudio = true;
  permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: true };
  connected = false;
  private listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();

  constructor(kind: LiveKitConnectionKind) {
    this.kind = kind;
  }

  async connect(): Promise<void> {
    this.connected = true;
    this.emit('connected');
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async publishTrack(): Promise<void> {}
  async unpublishTrack(): Promise<void> {}
  async unpublishAllLocalTracks(): Promise<void> {}
  setSubscribed(): void {}
  getRemotePublications(): readonly MediaRemoteTrackPublication[] {
    return [];
  }
  async startAudio(): Promise<void> {}
  stopRetries(): void {}

  on<K extends keyof MediaRoomEventMap>(event: K, listener: MediaRoomEventMap[K]): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as (...args: unknown[]) => void);
    return () => {
      set?.delete(listener as (...args: unknown[]) => void);
    };
  }

  emit<K extends keyof MediaRoomEventMap>(event: K, ...args: Parameters<MediaRoomEventMap[K]>): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  dispose(): void {
    this.connected = false;
    this.listeners.clear();
  }
}

vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>();
  return {
    ...actual,
    createLiveKitRoomAdapter: vi.fn((kind: LiveKitConnectionKind) => new FakeLiveKitConnection(kind)),
  };
});

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import App from '../../src/App';

function makeSnapshot(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    ...fixtureSnapshot,
    participants: [
      {
        userId: fixtureUser.id,
        username: fixtureUser.username,
        displayName: fixtureUser.displayName,
        avatarUrl: fixtureUser.avatarUrl,
        headline: fixtureUser.headline,
        level: fixtureUser.level,
        role: 'host',
        connected: true,
        socketId: pool.room.id,
        isMicOn: false,
        isCameraOn: false,
        isScreenSharing: false,
        status: 'coding',
      },
      fixtureOtherLiveParticipant,
    ],
    viewerCount: 2,
    previewEnabled: true,
    previewRevision: 1,
    previewPending: false,
    ...overrides,
  };
}

function installDefaultApi() {
  return installFetchStub({
    'POST /api/auth/refresh': {
      status: 200,
      body: { ok: true, accessToken: 'tok-087b', user: fixtureUser },
    },
    'GET /api/auth/me': { status: 200, body: { ok: true, user: fixtureUser } },
    'GET /api/users/onboarding': { status: 200, body: fixtureOnboarding },
    'GET /api/rooms': { status: 200, body: fixtureLobby },
    'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
    'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
    'GET /api/topics': { status: 200, body: { ok: true, topics: [] } },
    'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
    'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
    'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
    'GET /api/users/feed': { status: 200, body: fixtureUserFeed },
    'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
    'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
    'GET /api/users/study-plan': {
      status: 200,
      body: { ok: true, plan: { version: 0, items: [], currentId: null } },
    },
    'GET /api/notifications': {
      status: 200,
      body: { ok: true, notifications: [], unread: 0, nextCursor: null },
    },
    'GET /api/groups': { status: 200, body: { ok: true, groups: [] } },
    'GET /api/rooms/dsa-graph-sprint/preview': {
      status: 200,
      body: fixturePreview(),
    },
    'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
    'POST /api/rooms/room-1/leave': {
      status: 200,
      body: { ok: true, message: 'Left room successfully.' },
    },
  });
}

describe('Spec 087B — FE media:call-count wiring', () => {
  let fetchStub: ReturnType<typeof installFetchStub> | null = null;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    setAccessToken('tok-087b');
    window.history.pushState(null, '', '/rooms/dsa-graph-sprint');
    fetchStub = installDefaultApi();
  });

  afterEach(() => {
    fetchStub?.restore();
    fetchStub = null;
    setAccessToken(null);
    vi.restoreAllMocks();
  });

  async function enterRoom(user: ReturnType<typeof userEvent.setup>, snapshot?: Partial<RoomSnapshot>) {
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /^Join room$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('room:join', { ok: true, data: makeSnapshot(snapshot) });
    });
    await screen.findByRole('heading', { name: fixturePublicRoom.title });
  }

  it('uses only media:call-count for in-call total (silent callers, leave, explicit zero, stale revisions across rotations, Watch kept separate)', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    // Before media:call-count arrives, total is 0 and Watch stays separate (2 watching)
    expect(screen.getByText('0 in call')).toBeInTheDocument();
    expect(screen.getAllByText('2 watching').length).toBeGreaterThan(0);

    // Join video locally without media:call-count yet -> must NOT guess "1 in call" from local connected status
    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'av-jwt',
          expiresAt: '2026-12-31T08:00:00.000Z',
          mediaEpoch: 1,
          grantId: '55555555-5555-4555-8555-555555555555',
          screen: {
            url: 'ws://127.0.0.1:7880',
            token: 'screen-jwt',
            expiresAt: '2026-12-31T08:00:00.000Z',
          },
        },
      });
    });
    await screen.findByRole('button', { name: /Leave call/i });
    expect(screen.getByText('0 in call')).toBeInTheDocument();

    // Authoritative media:call-count with 3 silent callers (zero media:state publishers)
    await act(async () => {
      const payload: MediaCallCount = {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        mediaEpoch: 1,
        revision: 3,
        count: 3,
      };
      pool.room.trigger('media:call-count', payload);
    });
    expect(screen.getByText('3 in call')).toBeInTheDocument();
    expect(screen.getAllByText('2 watching').length).toBeGreaterThan(0);

    // Rotation to epoch 2 (revision 5, count 2), then stale out-of-order epoch 1 (revision 4, count 9) is ignored
    await act(async () => {
      pool.room.trigger('media:call-count', {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        mediaEpoch: 2,
        revision: 5,
        count: 2,
      } satisfies MediaCallCount);
      pool.room.trigger('media:call-count', {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        mediaEpoch: 1,
        revision: 4,
        count: 9,
      } satisfies MediaCallCount);
    });
    expect(screen.getByText('2 in call')).toBeInTheDocument();

    // Even if a stale media:state peer entry exists, explicit zero from media:call-count wins
    await act(async () => {
      pool.room.trigger('media:state', {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        mediaEpoch: 1,
        revision: 1,
        userId: fixtureOtherLiveParticipant.userId,
        identity: 'peer-av-1',
        sources: [],
      } satisfies MediaState);
      pool.room.trigger('media:call-count', {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        mediaEpoch: 2,
        revision: 6,
        count: 0,
      } satisfies MediaCallCount);
    });
    expect(screen.getByText('0 in call')).toBeInTheDocument();
    expect(screen.getAllByText('2 watching').length).toBeGreaterThan(0);
  });

  it('clears in-call total and revision on disconnect and session change until replay, and ignores wrong room/session payloads', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    await act(async () => {
      pool.room.trigger('media:call-count', {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        mediaEpoch: 1,
        revision: 10,
        count: 4,
      } satisfies MediaCallCount);
    });
    expect(screen.getByText('4 in call')).toBeInTheDocument();

    // Wrong roomId or wrong sessionId must be ignored
    await act(async () => {
      pool.room.trigger('media:call-count', {
        roomId: 'other-room',
        sessionId: 'session-1',
        mediaEpoch: 1,
        revision: 11,
        count: 7,
      } satisfies MediaCallCount);
      pool.room.trigger('media:call-count', {
        roomId: fixturePublicRoom.id,
        sessionId: 'other-session',
        mediaEpoch: 1,
        revision: 12,
        count: 8,
      } satisfies MediaCallCount);
    });
    expect(screen.getByText('4 in call')).toBeInTheDocument();

    // Socket disconnect clears count and revision until replay
    await act(async () => {
      pool.room.trigger('disconnect', 'transport close');
    });
    expect(screen.getByText('0 in call')).toBeInTheDocument();

    // Reconnect into a new session (session-2) -> revision resets so lower revision replay is accepted
    await act(async () => {
      pool.room.trigger('connect');
    });
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('room:join', {
        ok: true,
        data: makeSnapshot({ sessionId: 'session-2' }),
      });
    });

    // Stale session-1 payload ignored; fresh session-2 replay with revision 1 accepted
    await act(async () => {
      pool.room.trigger('media:call-count', {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        mediaEpoch: 2,
        revision: 99,
        count: 6,
      } satisfies MediaCallCount);
      pool.room.trigger('media:call-count', {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-2',
        mediaEpoch: null,
        revision: 1,
        count: 2,
      } satisfies MediaCallCount);
    });
    expect(screen.getByText('2 in call')).toBeInTheDocument();
  });
});
