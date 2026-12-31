import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AckResult, MediaJoin, RoomSnapshot } from '@nexus/contracts';
import type {
  LiveKitConnectionKind,
  MediaLocalPermissions,
  MediaRemoteTrackPublication,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import {
  createRoomMediaClient,
  type MediaSocketLike,
} from '../../src/features/room/media/mediaClient';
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
      body: { ok: true, accessToken: 'tok-087', user: fixtureUser },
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

function createFakeUnitSocket(): MediaSocketLike & {
  connected: boolean;
  calls: Array<{ event: string; payload: Record<string, unknown>; ack: (r: AckResult<unknown>) => void }>;
  findCalls(event: string): Array<{ event: string; payload: Record<string, unknown>; ack: (r: AckResult<unknown>) => void }>;
  trigger(event: string, ...args: unknown[]): void;
} {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const calls: Array<{ event: string; payload: Record<string, unknown>; ack: (r: AckResult<unknown>) => void }> = [];
  return {
    connected: true,
    calls,
    emit(event, payload, ack) {
      calls.push({ event, payload, ack });
    },
    on(event, listener) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener);
    },
    off(event, listener) {
      listeners.get(event)?.delete(listener);
    },
    findCalls(event) {
      return calls.filter((c) => c.event === event);
    },
    trigger(event, ...args) {
      for (const listener of [...(listeners.get(event) ?? [])]) {
        listener(...args);
      }
    },
  };
}

describe('Spec 087 — Call review regressions', () => {
  let fetchStub: ReturnType<typeof installFetchStub> | null = null;
  let origMediaDevices: MediaDevices | undefined;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    setAccessToken('tok-087');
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

  it('exposes reachable Stop sharing during pending screen-share confirmation AND on Dashboard active room bar', async () => {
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

    const user = userEvent.setup();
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

    // Start screen share -> ack returns pending (confirmation still in flight)
    await user.click(screen.getByRole('button', { name: /Share screen/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:source', { ok: true, data: { status: 'pending', revision: 1 } });
    });

    // Stop sharing must ALREADY be reachable while pending confirmation!
    const roomStopBtn = await screen.findByRole('button', { name: /^Stop sharing$/i });
    expect(roomStopBtn).toBeEnabled();

    // Navigate to Dashboard while screen share is still active/pending -> Stop sharing must be reachable in the persistent bar!
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    const bar = await screen.findByRole('region', { name: /Active study room bar/i });
    expect(bar.className).toContain('bottom-16');
    expect(bar.className).toContain('md:bottom-0');

    const dashboardStopBtn = await screen.findByRole('button', { name: /^Stop sharing$/i });
    await user.click(dashboardStopBtn);
    expect(screenTrack.stop).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(
        pool.room.emitted.some(
          (e) =>
            e.event === 'media:source' &&
            (e.args[0] as { source?: string; enabled?: boolean })?.source === 'screen_share' &&
            (e.args[0] as { enabled?: boolean })?.enabled === false,
        ),
      ).toBe(true),
    );
  });

  it('mediaClient.leaveCall retains pending leave grant context until confirmed removal and handles late ack/revocation safely across retry/rejoin', async () => {
    const ROOM_ID = '11111111-1111-4111-8111-111111111111';
    const SESSION_ID = '22222222-2222-4222-8222-222222222222';
    const USER_ID = '33333333-3333-4333-8333-333333333333';
    const GRANT_1 = '55555555-5555-4555-8555-555555555555';
    const GRANT_2 = '66666666-6666-4666-8666-666666666666';

    const makeJoin = (grantId: string, mediaEpoch: number): MediaJoin => ({
      url: 'ws://127.0.0.1:7880',
      token: 'av-jwt',
      expiresAt: '2026-12-31T08:00:00.000Z',
      mediaEpoch,
      grantId,
      screen: {
        url: 'ws://127.0.0.1:7880',
        token: 'screen-jwt',
        expiresAt: '2026-12-31T08:00:00.000Z',
      },
    });

    const fakeSocket = createFakeUnitSocket();
    const client = createRoomMediaClient({
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      userId: USER_ID,
      role: 'seated',
      socket: fakeSocket,
      createConnection: (kind) => new FakeLiveKitConnection(kind),
    });

    const join1 = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[0].ack({ ok: true, data: makeJoin(GRANT_1, 1) });
    await join1;

    // Leave call -> server acks pending removal
    await client.leaveCall();
    expect(fakeSocket.findCalls('media:leave')).toHaveLength(1);
    fakeSocket.findCalls('media:leave')[0].ack({ ok: true, data: { status: 'pending', revision: 1 } });

    await waitFor(() => expect(client.getState().revocationPending).toBe(true));

    // Late media:revoked(pending: false) confirms removal for GRANT_1 -> clears revocationPending
    fakeSocket.trigger('media:revoked', {
      roomId: ROOM_ID,
      grantId: GRANT_1,
      mediaEpoch: 1,
      pending: false,
    });
    expect(client.getState().revocationPending).toBe(false);
    expect(client.getState().status).toBe('idle');

    // Now test late ack/revocation NOT interfering with a subsequent joinCall (GRANT_2)
    const join2 = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[1].ack({ ok: true, data: makeJoin(GRANT_2, 2) });
    await join2;
    expect(client.getState().status).toBe('connected');

    // Leave GRANT_2, then immediately retry into GRANT_3 before GRANT_2 leave ack/revocation arrives
    await client.leaveCall();
    const GRANT_3 = '77777777-7777-4777-8777-777777777777';
    const join3 = client.joinCall({ userGesture: true });
    fakeSocket.findCalls('media:join')[2].ack({ ok: true, data: makeJoin(GRANT_3, 3) });
    await join3;
    expect(client.getState().status).toBe('connected');
    expect(client.getState().grantId).toBe(GRANT_3);

    // Late ack and revocation for GRANT_2 must NOT clobber GRANT_3!
    fakeSocket.findCalls('media:leave')[1].ack({ ok: true, data: { status: 'pending', revision: 2 } });
    fakeSocket.trigger('media:revoked', {
      roomId: ROOM_ID,
      grantId: GRANT_2,
      mediaEpoch: 2,
      pending: false,
    });
    expect(client.getState().status).toBe('connected');
    expect(client.getState().grantId).toBe(GRANT_3);
    expect(client.getState().revocationPending).toBe(false);

    client.dispose();
  });
});
