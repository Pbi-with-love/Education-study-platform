import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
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

interface AdapterRecord {
  kind: LiveKitConnectionKind;
  disconnected: boolean;
  subscribed: Array<{ identity: string; publicationSid: string; subscribed: boolean }>;
  emit: <K extends keyof MediaRoomEventMap>(
    event: K,
    ...args: Parameters<MediaRoomEventMap[K]>
  ) => void;
}

let adapterRecords: AdapterRecord[] = [];
let nextRemotePublicationsFactory: (
  kind: LiveKitConnectionKind,
  adapterIndex: number,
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

function createTrackingAdapter(kind: LiveKitConnectionKind): MediaRoomConnection {
  const listeners = new Map<keyof MediaRoomEventMap, Set<(...args: unknown[]) => void>>();
  const index = adapterRecords.length;
  let pubs = nextRemotePublicationsFactory(kind, index);
  const permissions: MediaLocalPermissions = { canSubscribe: true, canPublish: true };

  function emit<K extends keyof MediaRoomEventMap>(
    event: K,
    ...args: Parameters<MediaRoomEventMap[K]>
  ): void {
    for (const listener of [...(listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  const record: AdapterRecord = {
    kind,
    disconnected: false,
    subscribed: [],
    emit,
  };
  adapterRecords.push(record);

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
    async disconnect() {
      record.disconnected = true;
    },
    async publishTrack() {},
    async unpublishTrack() {},
    async unpublishAllLocalTracks() {},
    setSubscribed(identity, publicationSid, subscribed) {
      record.subscribed.push({ identity, publicationSid, subscribed });
      pubs = pubs.map((pub) => {
        if (pub.participantIdentity !== identity || pub.trackSid !== publicationSid) {
          return pub;
        }
        const updated: MediaRemoteTrackPublication = {
          ...pub,
          isSubscribed: subscribed,
          mediaStreamTrack: subscribed
            ? pub.mediaStreamTrack ??
              createFakeTrack(`track-${pub.kind}-${index + 1}`, pub.kind)
            : null,
        };
        if (subscribed) {
          emit('trackSubscribed', updated);
        } else {
          emit('trackUnsubscribed', updated);
        }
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
  return { ...actual, createLiveKitRoomAdapter: createTrackingAdapter };
});

import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  dropAndReturn,
  emit,
  installAppStub,
  renderAt,
  ROOM_PATH,
  runningTimer,
  sendTimer,
  sent,
} from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import {
  fixtureJoinResponse,
  fixtureOtherLiveParticipant,
  fixturePreview,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
} from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const LONG_TITLE =
  'Distributed Consensus, Raft Replication, Linearizability, and Fault-Tolerant State Machines Study Group Session';

describe('Spec 087 deterministic coverage audit', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    pool.reset();
    adapterRecords = [];
    nextRemotePublicationsFactory = () => [];
    window.localStorage.clear();
    stub = installAppStub();
    media = mockMedia();
    user = userEvent.setup();
  });

  afterEach(() => {
    media.restore();
    setAccessToken(null);
    stub.restore();
  });

  async function answerMediaJoin(
    grantId: string,
    extra: Record<string, unknown> = {},
  ) {
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-cov-tok',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId,
          mediaEpoch: 1,
          ...extra,
        },
      });
    });
  }

  it('binds exact initial fake track identity on video srcObject and swaps to new replacement track identity after client replacement', async () => {
    const initialTrack = createFakeTrack('cam-track-initial-1', 'video');
    const replacementTrack = createFakeTrack('cam-track-replacement-2', 'video');
    let avCount = 0;

    nextRemotePublicationsFactory = (kind) => {
      if (kind !== 'av') return [];
      avCount += 1;
      return [
        {
          participantIdentity: 'user-2',
          trackSid: `pub-cam-${avCount}`,
          kind: 'video',
          source: 'camera',
          isSubscribed: false,
          mediaStreamTrack: avCount === 1 ? initialTrack : replacementTrack,
        },
      ];
    };

    renderAt(ROOM_PATH);
    await enterThroughPreview(user, { silent: true });
    await answerJoin(pool.room, {
      sessionId: 'session-1',
      isLurker: true,
      participants: [{ ...fixtureOtherLiveParticipant, role: 'host' }],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /^Join video$/i }));
    await answerMediaJoin('33333333-3333-4333-8333-333333333301');
    await emit(pool.room, 'media:state', {
      roomId: 'room-1',
      sessionId: 'session-1',
      mediaEpoch: 1,
      userId: 'user-2',
      identity: 'user-2',
      sources: ['camera'],
      revision: 1,
    });

    const initialVideo = (await screen.findByLabelText('Maya Chen camera')) as HTMLVideoElement;
    await waitFor(() => {
      const stream = initialVideo.srcObject as MediaStream | null;
      expect(stream).not.toBeNull();
      const tracks = stream!.getVideoTracks();
      expect(tracks).toHaveLength(1);
      expect(tracks[0].id).toBe('cam-track-initial-1');
    });

    // Replace client via reconnect with new sessionId and unchanged seated roster
    await dropAndReturn(pool.room, {
      sessionId: 'session-2',
      isLurker: true,
      participants: [{ ...fixtureOtherLiveParticipant, role: 'host' }],
    });

    await user.click(await screen.findByRole('button', { name: /^Join video$/i }));
    await answerMediaJoin('33333333-3333-4333-8333-333333333302');
    await emit(pool.room, 'media:state', {
      roomId: 'room-1',
      sessionId: 'session-2',
      mediaEpoch: 1,
      userId: 'user-2',
      identity: 'user-2',
      sources: ['camera'],
      revision: 1,
    });

    const replacedVideo = (await screen.findByLabelText('Maya Chen camera')) as HTMLVideoElement;
    await waitFor(() => {
      const stream = replacedVideo.srcObject as MediaStream | null;
      expect(stream).not.toBeNull();
      const tracks = stream!.getVideoTracks();
      expect(tracks).toHaveLength(1);
      expect(tracks[0].id).toBe('cam-track-replacement-2');
      expect(tracks[0].id).not.toBe('cam-track-initial-1');
    });
  });

  it('hides populated watcher names and preview lock immediately on host demotion', async () => {
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      viewerCount: 1,
      participants: [
        { ...fixtureSelfLiveParticipant, role: 'host' },
        { ...fixtureOtherLiveParticipant, role: 'member' },
      ],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await emit(pool.room, 'room:watchers', {
      roomId: 'room-1',
      revision: 1,
      watchers: [{ userId: 'watch-1', displayName: 'Watcher Alice' }],
    });

    expect(await screen.findByText('Watcher Alice')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Preview lock/i })).toBeInTheDocument();

    // Demote host to member live
    await emit(pool.room, 'participant:updated', {
      roomId: 'room-1',
      participant: { ...fixtureSelfLiveParticipant, role: 'member' },
    });

    await waitFor(() => {
      expect(screen.queryByText('Watcher Alice')).not.toBeInTheDocument();
      expect(screen.queryByRole('switch', { name: /Preview lock/i })).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('1 watching').length).toBeGreaterThanOrEqual(1);
  });

  it('enforces post-join Watch restrictions: no publish controls, no screen connection, no shared screen rendered, and zero capture', async () => {
    nextRemotePublicationsFactory = (kind) => {
      if (kind === 'av') {
        return [
          {
            participantIdentity: 'user-2',
            trackSid: 'pub-screen-on-av',
            kind: 'video',
            source: 'screen_share',
            isSubscribed: false,
            mediaStreamTrack: createFakeTrack('illegal-screen-track', 'video'),
          },
        ];
      }
      return [];
    };

    renderAt(ROOM_PATH);
    await enterThroughPreview(user, { silent: true });
    await answerJoin(pool.room, {
      isLurker: true,
      participants: [{ ...fixtureOtherLiveParticipant, role: 'host' }],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /^Join video$/i }));
    await answerMediaJoin('33333333-3333-4333-8333-333333333303', {
      screen: {
        url: 'ws://127.0.0.1:7880',
        token: 'lk-unused-screen-tok',
      },
    });
    await emit(pool.room, 'media:state', {
      roomId: 'room-1',
      sessionId: 'session-1',
      mediaEpoch: 1,
      userId: 'user-2',
      identity: 'user-2',
      screenIdentity: 'user-2-screen',
      sources: ['screen_share'],
      revision: 1,
    });

    await screen.findByRole('button', { name: /^Leave call$/i });

    expect(adapterRecords.filter((a) => a.kind === 'av')).toHaveLength(1);
    expect(adapterRecords.filter((a) => a.kind === 'screen')).toHaveLength(0);
    expect(adapterRecords[0]!.subscribed).toEqual([]);
    expect(screen.queryByRole('button', { name: /^Mic (on|off)$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Cam (on|off)$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Share screen$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/is sharing screen/i)).not.toBeInTheDocument();
    expect(media.getUserMedia).not.toHaveBeenCalled();
  });

  it('mounts actual remote audio track while in call and cleans up call, audio elements, and controls on active tab takeover', async () => {
    const remoteAudioTrack = createFakeTrack('remote-audio-track-99', 'audio');
    nextRemotePublicationsFactory = (kind) =>
      kind === 'av'
        ? [
            {
              participantIdentity: 'user-2',
              trackSid: 'pub-audio-user-2',
              kind: 'audio',
              source: 'microphone',
              isSubscribed: false,
              mediaStreamTrack: remoteAudioTrack,
            },
          ]
        : [];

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

    await user.click(await screen.findByRole('button', { name: /^Join video$/i }));
    await answerMediaJoin('33333333-3333-4333-8333-333333333304');
    await emit(pool.room, 'media:state', {
      roomId: 'room-1',
      sessionId: 'session-1',
      mediaEpoch: 1,
      userId: 'user-2',
      identity: 'user-2',
      sources: ['microphone'],
      revision: 1,
    });

    await waitFor(() => {
      const audios = Array.from(document.querySelectorAll<HTMLAudioElement>('audio'));
      expect(audios.length).toBeGreaterThanOrEqual(1);
      const tracks = audios.flatMap((el) => (el.srcObject as MediaStream | null)?.getAudioTracks() ?? []);
      expect(tracks.map((t) => t.id)).toContain('remote-audio-track-99');
    });

    // Active tab takeover: newer tab joins with a different socketId
    await emit(pool.room, 'participant:updated', {
      roomId: 'room-1',
      participant: {
        ...fixtureSelfLiveParticipant,
        role: 'host',
        socketId: 'sock-newer-tab',
      },
    });

    expect(
      await screen.findByText('Sound, mic and camera work in your other tab.'),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(document.querySelectorAll('audio')).toHaveLength(0);
      expect(adapterRecords[0]!.disconnected).toBe(true);
    });
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Cam off$/i })).toBeDisabled();
  });

  it('verifies Mic/Cam, More menu items including Focus Mode, room:join without mediaState, and zero participant:media emissions', async () => {
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      participants: [
        { ...fixtureSelfLiveParticipant, role: 'host' },
        { ...fixtureOtherLiveParticipant, role: 'member' },
      ],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    // Require room:join before checking missing mediaState
    const joinPayloads = sent(pool.room, 'room:join') as Array<Record<string, unknown>>;
    expect(joinPayloads.length).toBeGreaterThanOrEqual(1);
    expect(joinPayloads[0]).not.toHaveProperty('mediaState');

    // Join video, enable mic, preview + share camera
    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await answerMediaJoin('33333333-3333-4333-8333-333333333305');

    await user.click(await screen.findByRole('button', { name: /^Mic off$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:source', { ok: true, data: { status: 'active', revision: 1 } });
    });
    expect(await screen.findByRole('button', { name: /^Mic on$/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    await user.click(await screen.findByRole('button', { name: /^Share camera$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:source', { ok: true, data: { status: 'active', revision: 2 } });
    });
    expect(await screen.findByRole('button', { name: /^Cam on$/i })).toBeInTheDocument();

    // Start Focus Mode -> folds chat rail and turns mic off
    await sendTimer(pool.room, runningTimer('focus'));
    expect(screen.getByRole('group', { name: 'Chat and questions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();

    // More menu items remain accessible while Focus Mode is active
    await user.click(screen.getByRole('button', { name: /^More$/i }));
    expect(await screen.findByRole('menuitem', { name: /People \(2\)/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Questions$/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Invite$/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Manage room$/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Close room$/i })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Recheck absence of legacy participant:media across full join + media lifecycle
    expect(sent(pool.room, 'participant:media')).toHaveLength(0);
    expect(sent(pool.room, 'media:source').length).toBeGreaterThanOrEqual(2);
  });

  it('keeps long room heading accessible with title attribute and avoids orphan separators across watcher counts', async () => {
    const longRoom = { ...fixturePublicRoom, title: LONG_TITLE };
    stub.setRoute('GET', `/api/rooms/${fixturePublicRoom.slug}/preview`, {
      status: 200,
      body: fixturePreview({ preview: { title: LONG_TITLE } }),
    });
    stub.setRoute('POST', `/api/rooms/${fixturePublicRoom.id}/join`, {
      status: 200,
      body: { ...fixtureJoinResponse, room: longRoom },
    });

    renderAt(ROOM_PATH);
    await enterThroughPreview(user, { silent: true });
    await answerJoin(pool.room, {
      isLurker: true,
      controllerUserId: 'user-2',
      viewerCount: 0,
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    const heading = screen.getByRole('heading', { level: 1, name: LONG_TITLE });
    expect(heading).toBeInTheDocument();
    expect(heading).toHaveAttribute('title', LONG_TITLE);
    expect(heading.className).toContain('truncate');

    const headerMetaRow = heading.nextElementSibling as HTMLElement;
    expect(headerMetaRow.className).toContain('flex-wrap');
    expect(headerMetaRow.querySelector('[aria-hidden="true"]')).toBeNull();

    await emit(pool.room, 'room:viewers', { roomId: 'room-1', count: 1 });
    const watcherText = within(headerMetaRow).getByText('1 watching');
    expect(watcherText.textContent?.trim()).toBe('1 watching');
    const sep = headerMetaRow.querySelector('[aria-hidden="true"]');
    expect(sep).not.toBeNull();
    expect(sep!.textContent?.trim()).toBe('·');

    await emit(pool.room, 'room:viewers', { roomId: 'room-1', count: 14 });
    expect(within(headerMetaRow).getByText('14 watching')).toBeInTheDocument();
    expect(within(headerMetaRow).queryByText('1 watching')).not.toBeInTheDocument();

    await emit(pool.room, 'room:viewers', { roomId: 'room-1', count: 0 });
    expect(within(headerMetaRow).queryByText(/watching/i)).not.toBeInTheDocument();
    expect(headerMetaRow.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it('shows single permission denial feedback after explicit mic capture refusal and does not retry automatically', async () => {
    media.restore();
    media = mockMedia({ hold: true });

    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      participants: [{ ...fixtureSelfLiveParticipant, role: 'host' }],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    // Spec 087: no auto-capture on room entry
    expect(media.getUserMedia).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await answerMediaJoin('33333333-3333-4333-8333-333333333306');

    await user.click(await screen.findByRole('button', { name: /^Mic off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(1));

    await act(async () => {
      media.pending[0].deny('NotAllowedError');
    });

    expect(media.getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();
    expect(await screen.findAllByText(/permission denied/i)).toHaveLength(1);
  });
});
