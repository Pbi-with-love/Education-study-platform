import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  LiveKitConnectionKind,
  MediaLocalPermissions,
  MediaRemoteTrackPublication,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import { RoomCallView } from '../../src/features/room/components/call';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();

let nextRemotePublicationsFactory: (
  kind: LiveKitConnectionKind,
) => MediaRemoteTrackPublication[] = () => [];

function createFakeTrack(id: string, kind: 'audio' | 'video'): MediaStreamTrack {
  return {
    id,
    kind,
    enabled: true,
    readyState: 'live',
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as MediaStreamTrack;
}

function createReviewAdapter(kind: LiveKitConnectionKind): MediaRoomConnection {
  const listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();
  let pubs = nextRemotePublicationsFactory(kind);
  const permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: true };

  function emit<K extends keyof MediaRoomEventMap>(
    event: K,
    ...args: Parameters<MediaRoomEventMap[K]>
  ): void {
    for (const listener of [...(listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  return {
    kind,
    get canPlaybackAudio() {
      return true;
    },
    get permissions() {
      return permissions;
    },
    async connect() {
      emit('connected');
    },
    async disconnect() {},
    async publishTrack() {},
    async unpublishTrack() {},
    async unpublishAllLocalTracks() {},
    setSubscribed(identity, publicationSid, subscribed) {
      pubs = pubs.map((pub) => {
        if (pub.participantIdentity !== identity || pub.trackSid !== publicationSid) {
          return pub;
        }
        const updated: MediaRemoteTrackPublication = {
          ...pub,
          isSubscribed: subscribed,
          mediaStreamTrack: subscribed ? pub.mediaStreamTrack : null,
        };
        if (subscribed) emit('trackSubscribed', updated);
        return updated;
      });
    },
    getRemotePublications(): readonly MediaRemoteTrackPublication[] {
      return pubs;
    },
    async startAudio() {
      emit('audioPlaybackStatusChanged', true);
    },
    stopRetries() {},
    on(event, listener) {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener as (...args: unknown[]) => void);
      return () => {
        set?.delete(listener as (...args: unknown[]) => void);
      };
    },
    dispose() {
      listeners.clear();
    },
  };
}

vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>();
  return { ...actual, createLiveKitRoomAdapter: createReviewAdapter };
});

import { setAccessToken } from '../../src/lib/http';
import { answerJoin, emit, installAppStub, renderAt, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

describe('Spec 087 UI & state review regressions (Astra msg_b17d5f63ffb4)', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    pool.reset();
    nextRemotePublicationsFactory = () => [];
    window.localStorage.clear();
    stub = installAppStub();
    media = mockMedia({ hold: true });
    user = userEvent.setup();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    media.restore();
    setAccessToken(null);
    stub.restore();
  });

  async function enterAndJoinVideo(grantId: string) {
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      sessionId: 'session-1',
      participants: [
        { ...fixtureSelfLiveParticipant, role: 'host' },
        { ...fixtureOtherLiveParticipant, role: 'member' },
      ],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-rev-tok',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId,
          mediaEpoch: 1,
          screen: {
            url: 'ws://127.0.0.1:7880',
            token: 'lk-rev-screen-tok',
          },
        },
      });
    });
    await screen.findByRole('button', { name: /^Leave call$/i });
  }

  it('keeps error alerts and Play audio visible and actionable when desktop call column is folded', async () => {
    const onPlayAudio = vi.fn();
    render(
      <RoomCallView
        layout="desktop"
        role="host"
        room={{ title: 'Folded Alert Room', onlineCount: 2, maxCapacity: 10 }}
        call={{
          status: 'connected',
          inCallCount: 2,
          audioPlaybackBlocked: true,
          error: {
            message: 'Camera permission denied. Allow camera access in your browser and try again.',
            retryable: false,
            source: 'camera',
          },
        }}
        media={{ isMicOn: false, isCameraOn: false, isScreenSharing: false }}
        participants={[
          { userId: 'u1', displayName: 'You', isSelf: true, isMicOn: false, isCameraOn: false },
        ]}
        watch={{ count: 0 }}
        isCallColumnFolded
        studyArea={<div>Study workspace</div>}
        callbacks={{ onPlayAudio }}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(/camera permission denied/i);
    const playBtn = screen.getByRole('button', { name: /^Play audio$/i });
    expect(playBtn).toBeVisible();
    await user.click(playBtn);
    expect(onPlayAudio).toHaveBeenCalledTimes(1);
  });

  it('surfaces newer camera and screen denials instead of letting an older mic denial mask them', async () => {
    const getDisplayMedia = vi.fn().mockRejectedValue(
      Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
    );
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      configurable: true,
      value: getDisplayMedia,
    });

    await enterAndJoinVideo('55555555-5555-4555-8555-555555555501');

    // 1. Mic denied first
    await user.click(screen.getByRole('button', { name: /^Mic off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(1));
    await act(async () => {
      media.pending[0].deny('NotAllowedError');
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/microphone permission denied/i);

    // 2. Camera denied later -> must replace older mic denial
    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(2));
    await act(async () => {
      media.pending[1].deny('NotAllowedError');
    });
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/camera permission denied/i);
    });

    // 3. Screen share denied later -> must replace older camera/mic denial
    await user.click(screen.getByRole('button', { name: /^Share screen$/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/screen sharing permission denied/i);
    });
  });

  it('clears stale host watcher names and watchersRevision across disconnect and reconnect', async () => {
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      sessionId: 'session-1',
      viewerCount: 1,
      participants: [
        { ...fixtureSelfLiveParticipant, role: 'host' },
        { ...fixtureOtherLiveParticipant, role: 'member' },
      ],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await emit(pool.room, 'room:watchers', {
      roomId: 'room-1',
      revision: 5,
      watchers: [{ userId: 'w-stale', displayName: 'Stale Watcher' }],
    });
    expect(await screen.findByText('Stale Watcher')).toBeInTheDocument();

    // Disconnect -> stale watcher name must clear immediately
    pool.room.connectMode = 'manual';
    await act(async () => {
      pool.room.connected = false;
      pool.room.trigger('disconnect', 'transport close');
    });
    await waitFor(() => {
      expect(screen.queryByText('Stale Watcher')).not.toBeInTheDocument();
    });

    // Reconnect and receive a fresh revision 1 watcher list -> must not be dropped by old revision 5
    pool.room.connectMode = 'auto';
    await act(async () => {
      pool.room.connected = true;
      pool.room.trigger('connect');
    });
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true),
    );
    await answerJoin(pool.room, {
      sessionId: 'session-1',
      viewerCount: 1,
      participants: [
        { ...fixtureSelfLiveParticipant, role: 'host' },
        { ...fixtureOtherLiveParticipant, role: 'member' },
      ],
    });

    await emit(pool.room, 'room:watchers', {
      roomId: 'room-1',
      revision: 1,
      watchers: [{ userId: 'w-fresh', displayName: 'Fresh Watcher' }],
    });
    expect(await screen.findByText('Fresh Watcher')).toBeInTheDocument();
    expect(screen.queryByText('Stale Watcher')).not.toBeInTheDocument();
  });

  it('disables Join video while pendingDisconnect is true on revoked/pending state', () => {
    render(
      <RoomCallView
        layout="desktop"
        role="member"
        room={{ title: 'Revoked Room', onlineCount: 2, maxCapacity: 10 }}
        call={{
          status: 'idle',
          inCallCount: 1,
          pendingDisconnect: true,
        }}
        media={{ isMicOn: false, isCameraOn: false, isScreenSharing: false }}
        participants={[
          { userId: 'u1', displayName: 'You', isSelf: true, isMicOn: false, isCameraOn: false },
        ]}
        watch={{ count: 0 }}
        studyArea={<div>Study workspace</div>}
        callbacks={{}}
      />,
    );

    expect(screen.getByText('Leaving call…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Join video$/i })).toBeDisabled();
  });

  it('shows Play audio when raw audio element playback is rejected and retries play() on user gesture', async () => {
    const remoteAudioTrack = createFakeTrack('blocked-audio-track-1', 'audio');
    nextRemotePublicationsFactory = (kind) =>
      kind === 'av'
        ? [
            {
              participantIdentity: 'user-2',
              trackSid: 'pub-audio-blocked',
              kind: 'audio',
              source: 'microphone',
              isSubscribed: false,
              mediaStreamTrack: remoteAudioTrack,
            },
          ]
        : [];

    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockRejectedValueOnce(Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' }))
      .mockResolvedValue(undefined);

    await enterAndJoinVideo('55555555-5555-4555-8555-555555555502');
    await emit(pool.room, 'media:state', {
      roomId: 'room-1',
      sessionId: 'session-1',
      mediaEpoch: 1,
      userId: 'user-2',
      identity: 'user-2',
      sources: ['microphone'],
      revision: 1,
    });

    const playBtn = await screen.findByRole('button', { name: /^Play audio$/i });
    expect(playSpy).toHaveBeenCalledTimes(1);

    await user.click(playBtn);
    await waitFor(() => {
      expect(playSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(screen.queryByRole('button', { name: /^Play audio$/i })).not.toBeInTheDocument();
    });
  });

  it('manages keyboard focus cleanly when entering and exiting Deep focus', async () => {
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    const deepFocusBtn = screen.getByRole('button', { name: /^Deep focus$/i });
    await user.click(deepFocusBtn);

    const exitFocusBtn = await screen.findByRole('button', { name: /^Exit focus$/i });
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(exitFocusBtn).toHaveFocus();
    });

    await user.click(exitFocusBtn);
    const restoredDeepFocusBtn = await screen.findByRole('button', { name: /^Deep focus$/i });
    await waitFor(() => {
      expect(document.activeElement).not.toBe(document.body);
      expect(restoredDeepFocusBtn).toHaveFocus();
    });
  });
});
