import fs from 'node:fs';
import path from 'node:path';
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
import { setPreference } from '../../src/lib/preferences';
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

const ROOM_SRC_DIR = path.resolve(process.cwd(), 'src', 'features', 'room');

class FakeLiveKitConnection implements MediaRoomConnection {
  readonly kind: LiveKitConnectionKind;
  canPlaybackAudio = true;
  permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: true };
  connected = false;
  connectCalls: Array<{ url: string; token: string; autoSubscribe: false }> = [];
  publishedSources: string[] = [];
  unpublishedSources: string[] = [];
  startAudioCalls = 0;
  disconnectCalls = 0;
  private listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();

  constructor(kind: LiveKitConnectionKind) {
    this.kind = kind;
  }

  async connect(url: string, token: string, options: { autoSubscribe: false }): Promise<void> {
    this.connectCalls.push({ url, token, autoSubscribe: options.autoSubscribe });
    this.connected = true;
    this.emit('connected');
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;
    this.connected = false;
  }

  async publishTrack(_track: unknown, source: 'microphone' | 'camera' | 'screen_share'): Promise<void> {
    this.publishedSources.push(source);
  }

  async unpublishTrack(source: 'microphone' | 'camera' | 'screen_share'): Promise<void> {
    this.unpublishedSources.push(source);
  }

  async unpublishAllLocalTracks(): Promise<void> {
    this.unpublishedSources.push('*');
  }

  setSubscribed(_participantIdentity: string, _trackSid: string, _subscribed: boolean): void {}

  getRemotePublications(): readonly MediaRemoteTrackPublication[] {
    return [];
  }

  async startAudio(): Promise<void> {
    this.startAudioCalls += 1;
    this.canPlaybackAudio = true;
    this.emit('audioPlaybackStatusChanged', true);
  }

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

const fakeConnections: FakeLiveKitConnection[] = [];
let nextAudioPlaybackBlocked = false;

vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>();
  return {
    ...actual,
    createLiveKitRoomAdapter: vi.fn((kind: LiveKitConnectionKind) => {
      const conn = new FakeLiveKitConnection(kind);
      if (kind === 'av' && nextAudioPlaybackBlocked) {
        conn.canPlaybackAudio = false;
      }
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

function walkSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function makeTrack(kind: 'audio' | 'video') {
  const listeners = new Set<() => void>();
  const track = {
    id: `${kind}-track-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    readyState: 'live',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
    addEventListener: vi.fn((_type: 'ended', cb: () => void) => {
      listeners.add(cb);
    }),
    removeEventListener: vi.fn((_type: 'ended', cb: () => void) => {
      listeners.delete(cb);
    }),
    triggerEnded() {
      track.readyState = 'ended';
      for (const cb of [...listeners]) cb();
    },
  };
  return track;
}

function makeSnapshot(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    ...fixtureSnapshot,
    previewEnabled: true,
    previewRevision: 1,
    previewPending: false,
    ...overrides,
  };
}

describe('Spec 087 — fe-room-video cutover', () => {
  let fetchStub: ReturnType<typeof installFetchStub>;
  let createdTracks: Array<ReturnType<typeof makeTrack>>;
  let getUserMediaMock: ReturnType<typeof vi.fn>;
  let getDisplayMediaMock: ReturnType<typeof vi.fn>;
  let origMediaDevices: MediaDevices | undefined;

  function installDefaultApi(overrides: Record<string, { status: number; body: unknown }> = {}) {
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
      'GET /api/sessions/session-1/summary': {
        status: 200,
        body: {
          ok: true,
          summary: {
            sessionId: 'session-1',
            startedAt: '2026-12-30T10:00:00.000Z',
            endedAt: '2026-12-30T10:25:00.000Z',
            room: { id: 'room-1', title: fixturePublicRoom.title, goalsDone: 0, goalsTotal: 0 },
            me: { studyMinutes: 25, focusMinutes: 25, goals: [] },
            participants: [],
            questions: { total: 0, answered: 0 },
          },
        },
      },
      ...overrides,
    });
  }

  beforeEach(() => {
    pool.reset();
    fakeConnections.length = 0;
    nextAudioPlaybackBlocked = false;
    createdTracks = [];

    getUserMediaMock = vi.fn(async (constraints: { audio?: boolean; video?: boolean }) => {
      const tracks: Array<ReturnType<typeof makeTrack>> = [];
      if (constraints.audio) {
        const t = makeTrack('audio');
        createdTracks.push(t);
        tracks.push(t);
      }
      if (constraints.video) {
        const t = makeTrack('video');
        createdTracks.push(t);
        tracks.push(t);
      }
      return {
        getTracks: () => tracks,
        getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
        getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
      };
    });

    getDisplayMediaMock = vi.fn(async () => {
      const t = makeTrack('video');
      createdTracks.push(t);
      return {
        getTracks: () => [t],
        getAudioTracks: () => [],
        getVideoTracks: () => [t],
      };
    });

    origMediaDevices = navigator.mediaDevices;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
        getDisplayMedia: getDisplayMediaMock,
      },
    });

    window.localStorage.clear();
    setAccessToken('tok-087');
    window.history.pushState(null, '', '/rooms/dsa-graph-sprint');
    fetchStub = installDefaultApi();
  });

  afterEach(() => {
    fetchStub.restore();
    setAccessToken(null);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: origMediaDevices,
    });
  });

  async function enterRoom(
    user: ReturnType<typeof userEvent.setup>,
    options: { lurk?: boolean; snapshot?: Partial<RoomSnapshot> } = {},
  ) {
    render(<App />);
    const buttonName = options.lurk ? /Watch silently/i : /^Join room$/i;
    const btn = await screen.findByRole('button', { name: buttonName });
    await user.click(btn);
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('room:join', {
        ok: true,
        data: makeSnapshot({
          isLurker: Boolean(options.lurk),
          ...options.snapshot,
        }),
      });
    });
    await screen.findByRole('heading', { name: fixturePublicRoom.title });
  }

  async function joinVideoCall(
    user: ReturnType<typeof userEvent.setup>,
    options: { isWatch?: boolean; grantId?: string; mediaEpoch?: number } = {},
  ) {
    const grantId = options.grantId ?? '11111111-1111-4111-8111-111111111111';
    const mediaEpoch = options.mediaEpoch ?? 1;
    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-av-token',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId,
          mediaEpoch,
          ...(options.isWatch
            ? {}
            : {
                screen: {
                  url: 'ws://127.0.0.1:7880',
                  token: 'lk-screen-token',
                  expiresAt: '2026-12-30T23:59:59.000Z',
                },
              }),
        },
      });
    });
    await screen.findByRole('button', { name: /Leave call/i });
    return { grantId, mediaEpoch };
  }

  describe('1. Legacy mesh removal and source purity', () => {
    it('removes useWebRtc, useLocalMedia, mesh signaling, participant media sends, VIEWERS_SEE_VIDEO, and client camera slot authority', () => {
      expect(fs.existsSync(path.join(ROOM_SRC_DIR, 'media', 'useWebRtc.ts'))).toBe(false);
      expect(fs.existsSync(path.join(ROOM_SRC_DIR, 'media', 'useLocalMedia.ts'))).toBe(false);

      const forbiddenPatterns: Array<[string, RegExp]> = [
        ['useWebRtc', /\buseWebRtc\b/],
        ['useLocalMedia', /\buseLocalMedia\b/],
        ['RTCPeerConnection', /\bRTCPeerConnection\b/],
        ['webrtc signaling', /['"]webrtc:/],
        ['screen-share signaling', /['"]screen-share:/],
        ['participant:media', /['"]participant:media['"]/],
        ['participant:screen-share', /['"]participant:screen-share['"]/],
        ['VIEWERS_SEE_VIDEO', /\bVIEWERS_SEE_VIDEO\b/],
        ['canTurnCameraOn', /\bcanTurnCameraOn\b/],
      ];

      for (const file of walkSourceFiles(ROOM_SRC_DIR)) {
        const content = fs.readFileSync(file, 'utf8');
        const rel = path.relative(ROOM_SRC_DIR, file);
        for (const [label, pattern] of forbiddenPatterns) {
          expect(content, `${rel} must not contain ${label}`).not.toMatch(pattern);
        }
      }
    });
  });

  describe('2. Entry, click-only Join video, Play audio, preview -> share camera, screen share, and Leave call vs Leave room', () => {
    it('does not auto-start devices or join media on preview or seat even with remembered camera/mic preferences, and omits mediaState from room:join', async () => {
      setPreference('camera', true);
      setPreference('microphone', true);

      const user = userEvent.setup();
      render(<App />);

      await screen.findByRole('button', { name: /^Join room$/i });
      // Preview must not offer legacy camera/mic auto-start switches
      expect(screen.queryByRole('switch', { name: /^Camera$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('switch', { name: /^Microphone$/i })).not.toBeInTheDocument();
      expect(getUserMediaMock).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: /^Join room$/i }));
      await waitFor(() =>
        expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true),
      );
      const joinPayload = pool.room.emitted.find((e) => e.event === 'room:join')
        ?.args[0] as Record<string, unknown>;
      expect(joinPayload).toBeDefined();
      expect(joinPayload.mediaState).toBeUndefined();

      await act(async () => {
        pool.room.answerAck('room:join', { ok: true, data: makeSnapshot() });
      });

      await screen.findByRole('heading', { name: fixturePublicRoom.title });
      expect(getUserMediaMock).not.toHaveBeenCalled();
      expect(pool.room.emitted.some((e) => e.event === 'media:join')).toBe(false);
      expect(pool.room.emitted.some((e) => e.event === 'participant:media')).toBe(false);

      // Explains viewer visibility and default-off devices before Join video
      expect(
        screen.getByText(/Viewers can hear you and see your camera when preview is enabled/i),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Join video$/i })).toBeInTheDocument();
    });

    it('handles Join video, Play audio when blocked, confirmed mic toggle, private camera preview -> cancel -> share, screen share -> stop sharing, and Leave call vs Leave room', async () => {
      nextAudioPlaybackBlocked = true;
      const user = userEvent.setup();
      await enterRoom(user);

      // Click Join video -> connecting state with Cancel
      await user.click(screen.getByRole('button', { name: /^Join video$/i }));
      expect(await screen.findByText(/Connecting to call/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Cancel$/i })).toBeInTheDocument();

      await waitFor(() =>
        expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
      );
      const grantId = '22222222-2222-4222-8222-222222222222';
      await act(async () => {
        pool.room.answerAck('media:join', {
          ok: true,
          data: {
            url: 'ws://127.0.0.1:7880',
            token: 'lk-av-token',
            expiresAt: '2026-12-30T23:59:59.000Z',
            grantId,
            mediaEpoch: 1,
            screen: {
              url: 'ws://127.0.0.1:7880',
              token: 'lk-screen-token',
              expiresAt: '2026-12-30T23:59:59.000Z',
            },
          },
        });
      });

      await screen.findByRole('button', { name: /Leave call/i });

      // Autoplay blocked -> Play audio button calls startAudio
      const playAudioBtn = await screen.findByRole('button', { name: /Play audio/i });
      await user.click(playAudioBtn);
      const avConn = fakeConnections.find((c) => c.kind === 'av')!;
      expect(avConn.startAudioCalls).toBe(1);

      // Confirmed mic state: click Mic off -> emits media:source microphone, stays Mic off until active confirmation
      await user.click(screen.getByRole('button', { name: /^Mic off$/i }));
      await waitFor(() =>
        expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
      );
      expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();
      await act(async () => {
        pool.room.answerAck('media:source', {
          ok: true,
          data: { status: 'pending', revision: 1 },
        });
      });
      await act(async () => {
        pool.room.trigger('media:source-status', {
          roomId: fixturePublicRoom.id,
          grantId,
          mediaEpoch: 1,
          source: 'microphone',
          status: 'active',
          revision: 2,
        });
      });
      expect(await screen.findByRole('button', { name: /^Mic on$/i })).toBeInTheDocument();

      // Private camera preview -> Cancel stops track and sends NO camera media:source
      await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
      const previewDialog = await screen.findByRole('dialog');
      expect(within(previewDialog).getByText(/Private camera preview/i)).toBeInTheDocument();
      expect(
        pool.room.emitted.filter(
          (e) =>
            e.event === 'media:source' &&
            (e.args[0] as { source?: string })?.source === 'camera',
        ),
      ).toHaveLength(0);

      const previewTrack = createdTracks.at(-1)!;
      await user.click(within(previewDialog).getByRole('button', { name: /^Cancel$/i }));
      expect(previewTrack.stop).toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Private camera preview -> Share camera sends media:source camera and confirms Cam on
      await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
      const previewDialog2 = await screen.findByRole('dialog');
      await user.click(within(previewDialog2).getByRole('button', { name: /^Share camera$/i }));
      await waitFor(() =>
        expect(
          pool.room.pendingAcks.some(
            (p) =>
              p.event === 'media:source' &&
              (p.payload as { source?: string })?.source === 'camera',
          ),
        ).toBe(true),
      );
      await act(async () => {
        pool.room.answerAck('media:source', {
          ok: true,
          data: { status: 'active', revision: 3 },
        });
      });
      expect(await screen.findByRole('button', { name: /^Cam on$/i })).toBeInTheDocument();

      // Share screen -> always-reachable Stop sharing
      await user.click(screen.getByRole('button', { name: /^Share screen$/i }));
      await waitFor(() =>
        expect(
          pool.room.pendingAcks.some(
            (p) =>
              p.event === 'media:source' &&
              (p.payload as { source?: string })?.source === 'screen_share',
          ),
        ).toBe(true),
      );
      await act(async () => {
        pool.room.answerAck('media:source', {
          ok: true,
          data: { status: 'active', revision: 4 },
        });
      });
      const stopSharingBtn = await screen.findByRole('button', { name: /^Stop sharing$/i });
      await user.click(stopSharingBtn);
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

      // Leave call keeps seat and room intact
      await user.click(screen.getByRole('button', { name: /Leave call/i }));
      await waitFor(() =>
        expect(pool.room.emitted.some((e) => e.event === 'media:leave')).toBe(true),
      );
      expect(pool.room.emitted.some((e) => e.event === 'room:leave')).toBe(false);
      expect(screen.getByRole('heading', { name: fixturePublicRoom.title })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Join video$/i })).toBeInTheDocument();

      // Leave room leaves the room and navigates to recap
      await user.click(screen.getByRole('button', { name: /Leave room/i }));
      await waitFor(() =>
        expect(pool.room.emitted.some((e) => e.event === 'room:leave')).toBe(true),
      );
      await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    });
  });

  describe('3. Fault handling, camera full, another tab, revocation, and visibilitychange', () => {
    it('handles SOURCE_FULL with Keep listening, MEDIA_IN_USE, MEDIA_UNAVAILABLE retry, pending revocation, and ignores visibilitychange alone', async () => {
      const user = userEvent.setup();
      await enterRoom(user);
      const { grantId } = await joinVideoCall(user);

      // visibilitychange alone must never leave call or room
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      });
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(pool.room.emitted.some((e) => e.event === 'media:leave')).toBe(false);
      expect(pool.room.emitted.some((e) => e.event === 'room:leave')).toBe(false);
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        value: 'visible',
      });

      // SOURCE_FULL on camera -> Keep listening preserves call
      await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
      const previewDialog = await screen.findByRole('dialog');
      await user.click(within(previewDialog).getByRole('button', { name: /^Share camera$/i }));
      await waitFor(() =>
        expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
      );
      await act(async () => {
        pool.room.answerAck('media:source', {
          ok: false,
          code: 'SOURCE_FULL',
          message: 'Camera slots are full.',
        });
      });
      expect(await screen.findByText(/No camera slots available/i)).toBeInTheDocument();
      const keepListeningBtn = screen.getByRole('button', { name: /Keep listening/i });
      await user.click(keepListeningBtn);
      expect(screen.queryByText(/No camera slots available/i)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Leave call/i })).toBeInTheDocument();

      // Pending revocation stops capture immediately and displays pending disconnect
      await act(async () => {
        pool.room.trigger('media:revoked', {
          roomId: fixturePublicRoom.id,
          grantId,
          mediaEpoch: 1,
          pending: true,
        });
      });
      expect(await screen.findByText(/Leaving call/i)).toBeInTheDocument();

      await act(async () => {
        pool.room.trigger('media:revoked', {
          roomId: fixturePublicRoom.id,
          grantId,
          mediaEpoch: 1,
          pending: false,
        });
      });
      await waitFor(() => expect(screen.queryByText(/Leaving call/i)).not.toBeInTheDocument());

      // MEDIA_IN_USE -> Call active in another tab
      await user.click(screen.getByRole('button', { name: /^Join video$/i }));
      await waitFor(() =>
        expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
      );
      await act(async () => {
        pool.room.answerAck('media:join', {
          ok: false,
          code: 'MEDIA_IN_USE',
          message: 'Call is active in another tab.',
        });
      });
      expect(await screen.findByText(/Call active in another tab/i)).toBeInTheDocument();

      // MEDIA_UNAVAILABLE -> live alert with Retry
      await user.click(screen.getByRole('button', { name: /^Join video$/i }));
      await waitFor(() =>
        expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
      );
      await act(async () => {
        pool.room.answerAck('media:join', {
          ok: false,
          code: 'MEDIA_UNAVAILABLE',
          message: 'Video service is temporarily unavailable.',
        });
      });
      const alert = await screen.findByRole('alert');
      expect(alert).toBeInTheDocument();
      expect(within(alert).getByRole('button', { name: /^Retry$/i })).toBeInTheDocument();
    });
  });

  describe('4. Watch privacy, Host preview lock, and stale watcher clearing', () => {
    it('shows watcher names and Preview lock switch to Host only, clears stale names on update/role loss, and hides them from non-host members', async () => {
      const user = userEvent.setup();
      await enterRoom(user, {
        snapshot: {
          viewerCount: 2,
          previewEnabled: true,
          previewRevision: 1,
          previewPending: false,
        },
      });

      await act(async () => {
        pool.room.trigger('room:watchers', {
          roomId: fixturePublicRoom.id,
          revision: 1,
          watchers: [
            { userId: 'watch-1', displayName: 'Watcher One' },
            { userId: 'watch-2', displayName: 'Watcher Two' },
          ],
        });
      });

      expect(await screen.findByText('Watcher One')).toBeInTheDocument();
      expect(screen.getByText('Watcher Two')).toBeInTheDocument();
      const lockSwitch = screen.getByRole('switch', { name: /Preview lock/i });
      expect(lockSwitch).not.toBeChecked();

      // Toggle Preview lock -> emits room:preview:set { roomId, requestId, enabled: false }
      await user.click(lockSwitch);
      await waitFor(() =>
        expect(pool.room.pendingAcks.some((p) => p.event === 'room:preview:set')).toBe(true),
      );
      const previewPayload = pool.room.emitted.find((e) => e.event === 'room:preview:set')
        ?.args[0] as { roomId: string; requestId: string; enabled: boolean };
      expect(previewPayload.roomId).toBe(fixturePublicRoom.id);
      expect(previewPayload.enabled).toBe(false);
      expect(typeof previewPayload.requestId).toBe('string');

      await act(async () => {
        pool.room.answerAck('room:preview:set', {
          ok: true,
          data: { enabled: false, revision: 2, pending: true },
        });
      });
      expect(await screen.findByText(/Updating preview lock/i)).toBeInTheDocument();

      await act(async () => {
        pool.room.trigger('room:preview', {
          roomId: fixturePublicRoom.id,
          enabled: false,
          revision: 3,
          pending: false,
        });
        pool.room.trigger('room:watchers', {
          roomId: fixturePublicRoom.id,
          revision: 2,
          watchers: [],
        });
      });
      expect(await screen.findByText(/Preview locked/i)).toBeInTheDocument();
      expect(screen.queryByText('Watcher One')).not.toBeInTheDocument();
      expect(screen.queryByText('Watcher Two')).not.toBeInTheDocument();
    });

    it('keeps Watch receive-only with no send controls, no shared screen, no watcher names, and no recap on room:watch-ended', async () => {
      const user = userEvent.setup();
      await enterRoom(user, {
        lurk: true,
        snapshot: {
          viewerCount: 1,
          participants: [
            { ...fixtureOtherLiveParticipant, role: 'host' },
          ],
        },
      });

      expect(screen.queryByRole('button', { name: /^Mic off$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Cam off$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Share screen$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('switch', { name: /Preview lock/i })).not.toBeInTheDocument();

      await joinVideoCall(user, { isWatch: true });

      // Host locks preview -> room:watch-ended ejects Watch to lobby without recap
      await act(async () => {
        pool.room.trigger('room:watch-ended', { roomId: fixturePublicRoom.id });
      });

      await waitFor(() => expect(window.location.pathname).toBe('/rooms'));
      expect(window.location.pathname).not.toContain('/summary');
    });
  });

  describe('5. Deep focus in a live call and Dashboard persistence', () => {
    it('prompts on Deep focus during a live call, stops capture and emits media:leave, preserves seat & timer, and never recaptures on Exit focus', async () => {
      const user = userEvent.setup();
      await enterRoom(user, {
        snapshot: {
          timer: {
            roomId: fixturePublicRoom.id,
            cycleType: 'focus',
            status: 'running',
            endsAt: Date.now() + 20 * 60 * 1000,
            remainingMs: null,
          },
        },
      });

      const { grantId } = await joinVideoCall(user);

      // Turn mic on and confirm
      await user.click(screen.getByRole('button', { name: /^Mic off$/i }));
      await waitFor(() =>
        expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
      );
      await act(async () => {
        pool.room.answerAck('media:source', {
          ok: true,
          data: { status: 'active', revision: 1 },
        });
      });
      expect(await screen.findByRole('button', { name: /^Mic on$/i })).toBeInTheDocument();
      const micTrack = createdTracks.at(-1)!;

      // Click Deep focus while in a live call -> confirmation dialog
      await user.click(screen.getByRole('button', { name: /Deep focus/i }));
      const confirmDialog = await screen.findByRole('dialog');
      expect(within(confirmDialog).getByText(/Leave the call and focus\?/i)).toBeInTheDocument();

      await user.click(within(confirmDialog).getByRole('button', { name: /Leave call and focus/i }));

      // Capture stops immediately, media:leave sent, seat & timer persist
      expect(micTrack.stop).toHaveBeenCalled();
      await waitFor(() =>
        expect(
          pool.room.emitted.some(
            (e) =>
              e.event === 'media:leave' &&
              (e.args[0] as { grantId?: string })?.grantId === grantId,
          ),
        ).toBe(true),
      );
      expect(pool.room.emitted.some((e) => e.event === 'room:leave')).toBe(false);
      expect(screen.getByRole('heading', { name: fixturePublicRoom.title })).toBeInTheDocument();

      // Exit focus -> never auto-recaptures or auto-rejoins call
      const callsBeforeExit = getUserMediaMock.mock.calls.length;
      const joinsBeforeExit = pool.room.emitted.filter((e) => e.event === 'media:join').length;

      await user.click(screen.getByRole('button', { name: /Exit focus/i }));
      expect(getUserMediaMock.mock.calls.length).toBe(callsBeforeExit);
      expect(pool.room.emitted.filter((e) => e.event === 'media:join').length).toBe(
        joinsBeforeExit,
      );
      expect(await screen.findByRole('button', { name: /^Join video$/i })).toBeInTheDocument();
    });

    it('keeps study state and shows persistent call bar with Return when navigating to Dashboard', async () => {
      const user = userEvent.setup();
      await enterRoom(user);
      await joinVideoCall(user);

      // Navigate to Dashboard via Sidebar
      const dashboardBtn = screen.getAllByRole('button', { name: /Dashboard/i })[0];
      await user.click(dashboardBtn);

      await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
      // Room and call stayed alive
      expect(pool.room.emitted.some((e) => e.event === 'room:leave')).toBe(false);
      expect(pool.room.emitted.some((e) => e.event === 'media:leave')).toBe(false);

      // Persistent bar shows room title and Return button
      const returnBtn = await screen.findByRole('button', { name: /^Return$/i });
      expect(returnBtn).toBeInTheDocument();
      await user.click(returnBtn);
      await waitFor(() => expect(window.location.pathname).toContain('/rooms/'));
      expect(screen.getByRole('button', { name: /Leave call/i })).toBeInTheDocument();
    });
  });
});
