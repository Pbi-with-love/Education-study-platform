import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  LiveKitConnectionKind,
  MediaLocalPermissions,
  MediaRemoteTrackPublication,
  MediaRoomConnection,
  MediaRoomEventMap,
} from '../../src/features/room/media/livekitAdapter';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();

interface RecordedAdapter {
  kind: LiveKitConnectionKind;
  subscribed: Array<{ identity: string; publicationSid: string; subscribed: boolean }>;
}

const adapters: RecordedAdapter[] = [];

function createFakeVideoTrack(id: string): MediaStreamTrack {
  return {
    id,
    kind: 'video',
    enabled: true,
    readyState: 'live',
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as MediaStreamTrack;
}

function createRosterTrackingAdapter(kind: LiveKitConnectionKind): MediaRoomConnection {
  const listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();
  const record: RecordedAdapter = { kind, subscribed: [] };
  adapters.push(record);

  const permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: false };
  let hostCameraPub: MediaRemoteTrackPublication = {
    participantIdentity: 'user-2',
    trackSid: 'pub-cam-user-2',
    kind: 'video',
    source: 'camera',
    isSubscribed: false,
    mediaStreamTrack: null,
  };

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
      record.subscribed.push({ identity, publicationSid, subscribed });
      if (
        subscribed &&
        identity === hostCameraPub.participantIdentity &&
        publicationSid === hostCameraPub.trackSid
      ) {
        hostCameraPub = {
          ...hostCameraPub,
          isSubscribed: true,
          mediaStreamTrack: createFakeVideoTrack(`track-${adapters.length}`),
        };
        emit('trackSubscribed', hostCameraPub);
      }
    },
    getRemotePublications(): readonly MediaRemoteTrackPublication[] {
      return kind === 'av' ? [hostCameraPub] : [];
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
  return { ...actual, createLiveKitRoomAdapter: createRosterTrackingAdapter };
});

import { setAccessToken } from '../../src/lib/http';
import { answerJoin, dropAndReturn, emit, installAppStub, renderAt, ROOM_PATH } from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant } from '../helpers/fixtures';

describe('Spec 087 regression: Watch visible remote roster across client creation and replacement', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    pool.reset();
    adapters.length = 0;
    window.localStorage.clear();
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  async function joinVideoAsWatch(
    user: ReturnType<typeof userEvent.setup>,
    grantId: string,
    sessionId = 'session-1',
  ) {
    await user.click(await screen.findByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-watch-tok',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId,
          mediaEpoch: 1,
        },
      });
    });
    await emit(pool.room, 'media:state', {
      roomId: 'room-1',
      sessionId,
      mediaEpoch: 1,
      userId: 'user-2',
      identity: 'user-2',
      sources: ['camera'],
      revision: 1,
    });
  }

  it('subscribes to preexisting seated host camera on initial Watch join without any roster change', async () => {
    const user = userEvent.setup();
    renderAt(ROOM_PATH);
    await enterThroughPreview(user, { silent: true });
    await answerJoin(pool.room, {
      isLurker: true,
      participants: [{ ...fixtureOtherLiveParticipant, role: 'host' }],
    });

    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await joinVideoAsWatch(user, '22222222-2222-4222-8222-222222222221');

    await waitFor(() => {
      const avAdapter = adapters.find((a) => a.kind === 'av');
      expect(avAdapter).toBeDefined();
      expect(avAdapter!.subscribed).toContainEqual({
        identity: 'user-2',
        publicationSid: 'pub-cam-user-2',
        subscribed: true,
      });
    });

    expect(await screen.findByLabelText('Maya Chen camera')).toBeInTheDocument();
  });

  it('re-applies unchanged preexisting seated roster when RoomProvider replaces the media client', async () => {
    const user = userEvent.setup();
    renderAt(ROOM_PATH);
    await enterThroughPreview(user, { silent: true });
    await answerJoin(pool.room, {
      sessionId: 'session-1',
      isLurker: true,
      participants: [{ ...fixtureOtherLiveParticipant, role: 'host' }],
    });

    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    await joinVideoAsWatch(user, '22222222-2222-4222-8222-222222222222');
    expect(await screen.findByLabelText('Maya Chen camera')).toBeInTheDocument();

    const adaptersBeforeReplace = adapters.length;

    // Reconnect with a new sessionId -> RoomProvider disposes and recreates the media client
    // while the seated roster (user-2) remains unchanged.
    await dropAndReturn(pool.room, {
      sessionId: 'session-2',
      isLurker: true,
      participants: [{ ...fixtureOtherLiveParticipant, role: 'host' }],
    });

    await joinVideoAsWatch(user, '22222222-2222-4222-8222-222222222223', 'session-2');

    await waitFor(() => {
      const replacementAv = adapters.slice(adaptersBeforeReplace).find((a) => a.kind === 'av');
      expect(replacementAv).toBeDefined();
      expect(replacementAv!.subscribed).toContainEqual({
        identity: 'user-2',
        publicationSid: 'pub-cam-user-2',
        subscribed: true,
      });
    });

    expect(await screen.findByLabelText('Maya Chen camera')).toBeInTheDocument();
  });
});
