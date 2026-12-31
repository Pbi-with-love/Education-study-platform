import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaState, RoomPreviewResponse, RoomSnapshot } from '@nexus/contracts';
import type {
  LiveKitConnectionKind,
  MediaLocalPermissions,
  MediaRemoteTrackPublication,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import { RoomPreview } from '../../src/features/room/components/RoomPreview';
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

class TrackingLiveKitConnection implements MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  canPlaybackAudio = true;
  permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: true };
  connected = false;
  subscriptionCalls: Array<{ identity: string; trackSid: string; subscribed: boolean }> = [];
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

  setSubscribed(participantIdentity: string, trackSid: string, subscribed: boolean): void {
    this.subscriptionCalls.push({ identity: participantIdentity, trackSid, subscribed });
  }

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

const fakeConnections: TrackingLiveKitConnection[] = [];

vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>();
  return {
    ...actual,
    createLiveKitRoomAdapter: vi.fn((kind: LiveKitConnectionKind) => {
      const conn = new TrackingLiveKitConnection(kind);
      fakeConnections.push(conn);
      return conn;
    }),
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
    timer: {
      roomId: fixturePublicRoom.id,
      cycleType: 'focus',
      status: 'running',
      endsAt: Date.now() + 20 * 60_000,
      remainingMs: null,
    },
    messages: [
      {
        id: 'msg-1',
        body: 'Before outage message',
        messageType: 'text',
        createdAt: '2026-04-12T10:00:00.000Z',
        senderUserId: fixtureUser.id,
        senderName: fixtureUser.displayName,
        senderAvatarUrl: null,
        questionId: null,
        reactions: [],
      },
    ],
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

describe('Spec 087 — Live recovery room regressions', () => {
  let fetchStub: ReturnType<typeof installFetchStub> | null = null;
  let origMediaDevices: MediaDevices | undefined;
  let hiddenValue = false;

  beforeEach(() => {
    fakeConnections.length = 0;
    pool.reset();
    window.localStorage.clear();
    setAccessToken('tok-087');
    origMediaDevices = navigator.mediaDevices;
    hiddenValue = false;
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hiddenValue,
    });
    window.history.pushState(null, '', '/rooms/dsa-graph-sprint');
    fetchStub = installDefaultApi();
  });

  afterEach(() => {
    vi.useRealTimers();
    fetchStub?.restore();
    fetchStub = null;
    setAccessToken(null);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: origMediaDevices,
    });
    vi.restoreAllMocks();
  });

  async function enterRoomAndJoinCall(user: ReturnType<typeof userEvent.setup>) {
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
  }

  it('RoomProvider binds document visibility: >60s hidden stops remote camera and screen subscriptions, retains audio and seat, restores on visible', async () => {
    const user = userEvent.setup();
    await enterRoomAndJoinCall(user);

    const avConn = fakeConnections.find((c) => c.kind === 'av')!;
    const screenConn = fakeConnections.find((c) => c.kind === 'screen')!;
    const peer = fixtureOtherLiveParticipant;

    await act(async () => {
      const statePayload: MediaState = {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        mediaEpoch: 1,
        revision: 1,
        userId: peer.userId,
        identity: 'peer-av-1',
        screenIdentity: 'peer-screen-1',
        sources: ['microphone', 'camera', 'screen_share'],
      };
      pool.room.trigger('media:state', statePayload);
      avConn.emit('trackPublished', {
        trackSid: 'tr-audio-1',
        participantIdentity: 'peer-av-1',
        kind: 'audio',
        source: 'microphone',
        isSubscribed: false,
      });
      avConn.emit('trackPublished', {
        trackSid: 'tr-cam-1',
        participantIdentity: 'peer-av-1',
        kind: 'video',
        source: 'camera',
        isSubscribed: false,
      });
      screenConn.emit('trackPublished', {
        trackSid: 'tr-screen-1',
        participantIdentity: 'peer-screen-1',
        kind: 'video',
        source: 'screen_share',
        isSubscribed: false,
      });
    });

    expect(avConn.subscriptionCalls).toContainEqual({
      identity: 'peer-av-1',
      trackSid: 'tr-audio-1',
      subscribed: true,
    });
    expect(avConn.subscriptionCalls).toContainEqual({
      identity: 'peer-av-1',
      trackSid: 'tr-cam-1',
      subscribed: true,
    });
    expect(screenConn.subscriptionCalls).toContainEqual({
      identity: 'peer-screen-1',
      trackSid: 'tr-screen-1',
      subscribed: true,
    });

    vi.useFakeTimers();

    // Background tab: document.hidden flips to true and visibilitychange fires
    hiddenValue = true;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(62_500);
    });

    expect(avConn.subscriptionCalls).toContainEqual({
      identity: 'peer-av-1',
      trackSid: 'tr-cam-1',
      subscribed: false,
    });
    expect(screenConn.subscriptionCalls).toContainEqual({
      identity: 'peer-screen-1',
      trackSid: 'tr-screen-1',
      subscribed: false,
    });
    expect(
      avConn.subscriptionCalls.some(
        (c) => c.trackSid === 'tr-audio-1' && c.subscribed === false,
      ),
    ).toBe(false);
    expect(screen.getByRole('button', { name: /Leave call/i })).toBeInTheDocument();

    // Return to foreground: camera and screen re-subscribe
    avConn.subscriptionCalls.length = 0;
    screenConn.subscriptionCalls.length = 0;
    hiddenValue = false;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(1_100);
    });

    expect(avConn.subscriptionCalls).toContainEqual({
      identity: 'peer-av-1',
      trackSid: 'tr-cam-1',
      subscribed: true,
    });
    expect(screenConn.subscriptionCalls).toContainEqual({
      identity: 'peer-screen-1',
      trackSid: 'tr-screen-1',
      subscribed: true,
    });
  });

  it('SFU outage and restart UI: shows enabled Retry after outage clears, keeps chat/timer/seat, and explicit retry joins with devices off', async () => {
    const micTrack = makeTrack('audio');
    const getUserMedia = vi.fn(async () => ({
      getTracks: () => [micTrack],
      getAudioTracks: () => [micTrack],
      getVideoTracks: () => [],
    }));
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia },
    });

    const user = userEvent.setup();
    await enterRoomAndJoinCall(user);

    await user.click(screen.getByRole('button', { name: 'Mic off' }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:source', { ok: true, data: { status: 'active', revision: 1 } });
    });

    const avConn = fakeConnections.find((c) => c.kind === 'av')!;

    // SFU outage starts
    await act(async () => {
      avConn.emit('reconnecting');
      pool.room.trigger('media:revoked', {
        roomId: fixturePublicRoom.id,
        grantId: '55555555-5555-4555-8555-555555555555',
        mediaEpoch: 1,
        pending: true,
      });
    });

    expect(screen.getByText('Leaving call…')).toBeInTheDocument();
    expect(screen.getByText('Before outage message')).toBeInTheDocument();

    // SFU restarts and backend completes cleanup
    await act(async () => {
      pool.room.trigger('media:revoked', {
        roomId: fixturePublicRoom.id,
        grantId: '55555555-5555-4555-8555-555555555555',
        mediaEpoch: 1,
        pending: false,
      });
      pool.room.trigger('media:rejoin', {
        roomId: fixturePublicRoom.id,
        grantId: '55555555-5555-4555-8555-555555555555',
        mediaEpoch: 1,
        nextMediaEpoch: 2,
      });
    });

    const retryBtn = await screen.findByRole('button', { name: 'Retry' });
    expect(retryBtn).toBeEnabled();
    expect(screen.getByText('Before outage message')).toBeInTheDocument();

    // Explicit same-tab retry
    await user.click(retryBtn);
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'av-jwt-2',
          expiresAt: '2026-12-31T08:00:00.000Z',
          mediaEpoch: 2,
          grantId: '66666666-6666-4666-8666-666666666666',
          screen: {
            url: 'ws://127.0.0.1:7880',
            token: 'screen-jwt-2',
            expiresAt: '2026-12-31T08:00:00.000Z',
          },
        },
      });
    });

    await screen.findByRole('button', { name: /Leave call/i });
    expect(screen.getByRole('button', { name: 'Mic off' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cam off' })).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('RoomPreview when preview is locked: shows explicit preview-locked explanation and Join room instead of generic error', async () => {
    const onJoin = vi.fn();
    const lockedData: RoomPreviewResponse = {
      ok: true,
      roomId: fixturePublicRoom.id,
      join: { allowed: true, code: null },
      silent: { allowed: false, code: 'INVALID_STATE' },
      preview: null,
    };

    const user = userEvent.setup();
    render(
      <RoomPreview
        data={lockedData}
        dataUpdatedAt={Date.now()}
        failure={null}
        isJoining={false}
        errorMessage=""
        onRetry={vi.fn()}
        onJoin={onJoin}
        onWatch={vi.fn()}
        onBackToRooms={vi.fn()}
      />,
    );

    expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument();
    expect(screen.getByText(/preview is locked/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Watch silently' })).not.toBeInTheDocument();

    const joinBtn = screen.getByRole('button', { name: 'Join room' });
    expect(joinBtn).toBeEnabled();
    await user.click(joinBtn);
    expect(onJoin).toHaveBeenCalledWith(fixturePublicRoom.id, false, false);
  });
});
