import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomSnapshot } from '@nexus/contracts';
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

const GRANT_1 = '55555555-5555-4555-8555-555555555555';

function makeTrack(kind: 'audio' | 'video') {
  return {
    id: `${kind}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    readyState: 'live' as const,
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
}

function makeSnapshot(): RoomSnapshot {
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
    previewEnabled: true,
    previewRevision: 1,
    previewPending: false,
  };
}

function installDefaultApi() {
  return installFetchStub({
    'POST /api/auth/refresh': {
      status: 200,
      body: { ok: true, accessToken: 'tok-087-share', user: fixtureUser },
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

describe('Spec 087 — Pending vs confirmed screen-share labels and Stop reachability', () => {
  let fetchStub: ReturnType<typeof installFetchStub> | null = null;
  let origMediaDevices: MediaDevices | undefined;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    setAccessToken('tok-087-share');
    origMediaDevices = navigator.mediaDevices;
    window.history.pushState(null, '', '/rooms/dsa-graph-sprint');
    fetchStub = installDefaultApi();
  });

  afterEach(() => {
    fetchStub?.restore();
    fetchStub = null;
    setAccessToken(null);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: origMediaDevices,
    });
    vi.restoreAllMocks();
  });

  async function setupPendingScreenShare(user: ReturnType<typeof userEvent.setup>) {
    const screenTrack = makeTrack('video');
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(),
        getDisplayMedia: vi.fn(async () => ({
          getTracks: () => [screenTrack],
          getAudioTracks: () => [],
          getVideoTracks: () => [screenTrack],
        })),
      },
    });

    render(<App />);

    await user.click(await screen.findByRole('button', { name: /^Join room$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('room:join', { ok: true, data: makeSnapshot() });
    });
    await screen.findByRole('heading', { name: fixturePublicRoom.title });

    await user.click(await screen.findByRole('button', { name: /^Join video$/i }));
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
          grantId: GRANT_1,
          screen: {
            url: 'ws://127.0.0.1:7880',
            token: 'screen-jwt',
            expiresAt: '2026-12-31T08:00:00.000Z',
          },
        },
      });
    });
    await screen.findByRole('button', { name: /Leave call/i });

    await user.click(screen.getByRole('button', { name: /Share screen/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:source', { ok: true, data: { status: 'pending', revision: 1 } });
    });

    return { screenTrack };
  }

  it('1–3: distinguishes pending ("Starting screen share…") from confirmed ("You are sharing your screen" / "Sharing screen") in both room and Dashboard', async () => {
    const user = userEvent.setup();
    await setupPendingScreenShare(user);

    // 1. Room while pending: shows "Starting screen share…", NOT confirmed text; Stop enabled; Share screen absent
    expect(screen.getByText('Starting screen share…')).toBeInTheDocument();
    expect(screen.queryByText('You are sharing your screen')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Stop sharing$/i })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Share screen/i })).not.toBeInTheDocument();

    // 2. Dashboard bar while pending: shows "Starting screen share", NOT "Sharing screen"; Stop enabled
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    const bar = await screen.findByRole('region', { name: /Active study room bar/i });
    expect(within(bar).getByText(/Starting screen share/)).toBeInTheDocument();
    expect(within(bar).queryByText(/Sharing screen/)).not.toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: /^Stop sharing$/i })).toBeEnabled();

    // 3. media:source-status active with higher revision switches both Dashboard and Room to confirmed labels
    await act(async () => {
      pool.room.trigger('media:source-status', {
        roomId: fixturePublicRoom.id,
        grantId: GRANT_1,
        mediaEpoch: 1,
        source: 'screen_share',
        status: 'active',
        revision: 2,
      });
    });

    expect(within(bar).getByText(/Sharing screen/)).toBeInTheDocument();
    expect(within(bar).queryByText(/Starting screen share/)).not.toBeInTheDocument();

    await user.click(within(bar).getByRole('button', { name: /^Return$/i }));
    expect(await screen.findByText('You are sharing your screen')).toBeInTheDocument();
    expect(screen.queryByText('Starting screen share…')).not.toBeInTheDocument();
  });

  it('4: stopping while pending stops the track and ignores a late active status', async () => {
    const user = userEvent.setup();
    const { screenTrack } = await setupPendingScreenShare(user);

    await user.click(screen.getByRole('button', { name: /^Stop sharing$/i }));
    expect(screenTrack.stop).toHaveBeenCalledTimes(1);

    await act(async () => {
      pool.room.trigger('media:source-status', {
        roomId: fixturePublicRoom.id,
        grantId: GRANT_1,
        mediaEpoch: 1,
        source: 'screen_share',
        status: 'active',
        revision: 2,
      });
    });

    expect(screen.queryByText('You are sharing your screen')).not.toBeInTheDocument();
    expect(screen.queryByText('Starting screen share…')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Stop sharing$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Share screen/i })).toBeEnabled();
  });
});
