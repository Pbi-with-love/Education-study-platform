import { act, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { LiveParticipant } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  dropAndReturn,
  emit,
  installAppStub,
  renderAt,
  ROOM_PATH,
  sent,
} from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant } from '../helpers/fixtures';
import { makeTrack, mockMedia } from '../helpers/media';

interface FakeTransceiver {
  direction: string;
  sender: { track: unknown; replaceTrack: (track: unknown) => Promise<void> };
  receiver: { track: { kind: string } };
}

// A peer that records what is added, replaced and applied, in order.
class RecordingPeer {
  static all: RecordingPeer[] = [];
  ontrack: ((event: { streams: MediaStream[]; track: unknown }) => void) | null = null;
  onicecandidate: ((event: unknown) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  connectionState = 'new';
  signalingState = 'stable';
  transceivers: FakeTransceiver[] = [];
  added: string[] = [];
  candidates: unknown[] = [];
  remoteSet = false;
  closed = false;

  constructor() {
    RecordingPeer.all.push(this);
  }

  private make(kind: string, direction: string): FakeTransceiver {
    const transceiver: FakeTransceiver = {
      direction,
      sender: {
        track: null,
        async replaceTrack(track: unknown) {
          this.track = track;
        },
      },
      receiver: { track: { kind } },
    };
    this.transceivers.push(transceiver);
    return transceiver;
  }

  addTransceiver(kind: string, init?: { direction?: string }) {
    this.added.push(kind);
    return this.make(kind, init?.direction ?? 'sendrecv');
  }
  addTrack() {
    this.added.push('track');
  }
  getTransceivers() {
    return this.transceivers;
  }
  async createOffer() {
    return { type: 'offer', sdp: 'offer' };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'answer' };
  }
  async setLocalDescription(description?: { type?: string }) {
    this.signalingState = description?.type === 'offer' ? 'have-local-offer' : 'stable';
  }
  async setRemoteDescription(description?: { type?: string }) {
    this.remoteSet = true;
    this.signalingState = 'stable';
    if (description?.type === 'offer' && this.transceivers.length === 0) {
      this.make('audio', 'recvonly');
      this.make('video', 'recvonly');
    }
  }
  async addIceCandidate(candidate: unknown) {
    if (!this.remoteSet) throw new Error('no remote description');
    this.candidates.push(candidate);
  }
  close() {
    this.closed = true;
    this.connectionState = 'closed';
  }
}

const open = () => RecordingPeer.all.filter((peer) => !peer.closed);
const directions = (peer: RecordingPeer) =>
  peer.transceivers.map((t) => [t.receiver.track.kind, t.direction]);
const sentTrack = (peer: RecordingPeer, kind: string) =>
  peer.transceivers.find((t) => t.receiver.track.kind === kind)?.sender.track ?? null;

const maya = (overrides: Partial<LiveParticipant> = {}): LiveParticipant => ({
  ...fixtureOtherLiveParticipant,
  ...overrides,
});
const people = (other: LiveParticipant = maya()) => [fixtureSelfLiveParticipant, other];
const offerFrom = (socketId: string) => ({
  roomId: 'room-1',
  sourceSocketId: socketId,
  description: { type: 'offer', sdp: 'offer' },
});
const offers = () => sent(pool.room, 'webrtc:offer');

describe('spec 028: media added after joining', () => {
  const OriginalPeer = globalThis.RTCPeerConnection;
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    RecordingPeer.all = [];
    Object.defineProperty(globalThis, 'RTCPeerConnection', {
      configurable: true,
      writable: true,
      value: RecordingPeer,
    });
    stub = installAppStub();
    media = mockMedia();
    user = userEvent.setup();
  });

  afterEach(() => {
    vi.useRealTimers();
    toast.dismiss();
    media.restore();
    window.localStorage.clear();
    setAccessToken(null);
    stub.restore();
    Object.defineProperty(globalThis, 'RTCPeerConnection', {
      configurable: true,
      writable: true,
      value: OriginalPeer,
    });
  });

  async function enterRoom(
    u: UserEvent,
    opts: { snapshot?: Partial<import('@nexus/contracts').RoomSnapshot>; silent?: boolean } = {},
  ) {
    const view = renderAt(ROOM_PATH);
    await enterThroughPreview(u, { silent: opts.silent });
    await answerJoin(pool.room, { isLurker: opts.silent ?? false, ...opts.snapshot });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    return view;
  }

  it('asks for no permission on a join without media, also after chat, join, leave and phase events', async () => {
    await enterRoom(user);
    await emit(pool.room, 'participant:joined', {
      roomId: 'room-1',
      participant: maya({ userId: 'user-3', socketId: 'sock-sam', displayName: 'Sam' }),
    });
    await emit(pool.room, 'participant:left', { roomId: 'room-1', userId: 'user-3' });
    await emit(pool.room, 'room:phase:changed', { roomId: 'room-1', phase: 'SOLUTION' });

    expect(media.getUserMedia).not.toHaveBeenCalled();
  });

  it('offers one audio and one video transceiver in both directions as a participant', async () => {
    await enterRoom(user);
    await waitFor(() => expect(offers()).toHaveLength(1));

    expect(open()[0].added).toEqual(['audio', 'video']);
    expect(directions(open()[0])).toEqual([
      ['audio', 'sendrecv'],
      ['video', 'sendrecv'],
    ]);
  });

  it('offers to receive only as a viewer, without asking for anything', async () => {
    await enterRoom(user, { silent: true, snapshot: { participants: [maya()] } });
    await waitFor(() => expect(offers()).toHaveLength(1));

    expect(directions(open()[0])).toEqual([
      ['audio', 'recvonly'],
      ['video', 'recvonly'],
    ]);
    expect(media.getUserMedia).not.toHaveBeenCalled();
  });

  it('answers on the offered transceivers and adds none of its own', async () => {
    await enterRoom(user, { snapshot: { participants: [fixtureSelfLiveParticipant] } });
    await emit(pool.room, 'webrtc:offer', offerFrom('sock-viewer'));
    await waitFor(() => expect(sent(pool.room, 'webrtc:answer')).toHaveLength(1));

    expect(open()[0].added).toEqual([]);
    expect(directions(open()[0])).toEqual([
      ['audio', 'sendrecv'],
      ['video', 'sendrecv'],
    ]);
  });

  it('buffers ICE candidates that come before the description', async () => {
    await enterRoom(user);
    await waitFor(() => expect(offers()).toHaveLength(1));
    const candidate = { candidate: 'candidate:early', sdpMid: '0', sdpMLineIndex: 0 };

    await emit(pool.room, 'webrtc:ice-candidate', {
      roomId: 'room-1',
      sourceSocketId: 'sock-maya',
      candidate,
    });
    expect(open()[0].candidates).toHaveLength(0);

    await emit(pool.room, 'webrtc:answer', {
      roomId: 'room-1',
      sourceSocketId: 'sock-maya',
      description: { type: 'answer', sdp: 'answer' },
    });
    await waitFor(() => expect(open()[0].candidates).toHaveLength(1));
  });

  it('sends a camera switched on later through the same peer, with no new offer', async () => {
    await enterRoom(user);
    await waitFor(() => expect(offers()).toHaveLength(1));
    const peer = open()[0];

    await user.click(screen.getByRole('button', { name: /^Turn camera on/i }));
    await waitFor(() => expect(sentTrack(peer, 'video')).toBe(media.tracks[0]));

    expect(media.getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: expect.anything() }));
    expect(sentTrack(peer, 'audio')).toBeNull();
    expect(offers()).toHaveLength(1);
    expect(open()).toEqual([peer]);
    expect(sent(pool.room, 'participant:media')).toContainEqual(
      expect.objectContaining({ isCameraOn: true, isMicOn: false }),
    );
  });

  it('is in the room and shows toasts while getUserMedia never answers', async () => {
    media.restore();
    media = mockMedia({ hold: true });
    renderAt(ROOM_PATH);
    await user.click(await screen.findByRole('switch', { name: 'Camera' }));
    await enterThroughPreview(user);
    await answerJoin(pool.room);

    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    await waitFor(() => expect(media.pending).toHaveLength(1));
    await emit(pool.live, 'achievement:unlocked', {
      code: 'WHILE_PROMPT_OPEN',
      name: 'While Prompt Open',
      description: 'd',
      rarity: 'common',
    });
    expect(await screen.findByText('While Prompt Open')).toBeInTheDocument();
  });

  it('stops a device that is granted after leaving', async () => {
    media.restore();
    media = mockMedia({ hold: true });
    renderAt(ROOM_PATH);
    await user.click(await screen.findByRole('switch', { name: 'Microphone' }));
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    await waitFor(() => expect(media.pending).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));

    await act(async () => {
      media.pending[0].grant();
    });

    await waitFor(() => expect(media.tracks[0].stop).toHaveBeenCalled());
  });

  it('asks each kind alone when the machine lacks one of the two', async () => {
    media.restore();
    media = mockMedia({ hold: true });
    renderAt(ROOM_PATH);
    await user.click(await screen.findByRole('switch', { name: 'Camera' }));
    await user.click(screen.getByRole('switch', { name: 'Microphone' }));
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    await waitFor(() => expect(media.pending).toHaveLength(1));

    await act(async () => {
      media.pending[0].deny('NotFoundError');
    });
    await waitFor(() => expect(media.pending).toHaveLength(2));
    await act(async () => {
      media.pending[1].grant();
    });
    await waitFor(() => expect(media.pending).toHaveLength(3));
    await act(async () => {
      media.pending[2].deny('NotFoundError');
    });

    expect(media.getUserMedia).toHaveBeenCalledTimes(3);
    expect(media.tracks).toHaveLength(1);
  });

  it('does not ask again after a refusal, and says so once', async () => {
    media.restore();
    media = mockMedia({ hold: true });
    renderAt(ROOM_PATH);
    await user.click(await screen.findByRole('switch', { name: 'Camera' }));
    await user.click(screen.getByRole('switch', { name: 'Microphone' }));
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    await waitFor(() => expect(media.pending).toHaveLength(1));

    await act(async () => {
      media.pending[0].deny('NotAllowedError');
    });

    expect(await screen.findAllByText(/permission denied/i)).toHaveLength(1);
    expect(media.getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /^Unmute microphone/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Turn camera on/i })).toBeInTheDocument();
  });

  it('keeps a remote stream when a track arrives without one', async () => {
    await enterRoom(user, { snapshot: { participants: people(maya({ isCameraOn: true })) } });
    await waitFor(() => expect(offers()).toHaveLength(1));
    const track = makeTrack('video');

    await act(async () => {
      open()[0].ontrack?.({ streams: [], track });
    });

    await waitFor(() => {
      const videos = [...document.querySelectorAll<HTMLVideoElement>('[data-slot="video-tile"] video')];
      const tracks = videos.flatMap((v) => (v.srcObject as MediaStream | null)?.getTracks() ?? []);
      expect(tracks).toContain(track);
    });
  });

  it('keeps the peer of an unlisted socket through chat, join and phase events, until its connection ends', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await enterRoom(user, { snapshot: { participants: [fixtureSelfLiveParticipant] } });
    await emit(pool.room, 'webrtc:offer', offerFrom('sock-viewer'));
    await waitFor(() => expect(sent(pool.room, 'webrtc:answer')).toHaveLength(1));
    const viewerPeer = open()[0];

    await emit(pool.room, 'chat:new', {
      id: 'msg-peer',
      roomId: 'room-1',
      sessionId: 'session-1',
      body: 'hello',
      messageType: 'text',
      questionId: null,
      createdAt: '2026-12-20T10:30:00.000Z',
      senderUserId: 'user-2',
      senderName: 'Maya Chen',
      senderAvatarUrl: null,
    });
    await emit(pool.room, 'participant:joined', { roomId: 'room-1', participant: maya() });
    await emit(pool.room, 'room:phase:changed', { roomId: 'room-1', phase: 'SOLUTION' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });

    expect(viewerPeer.closed).toBe(false);
    expect(offers().filter((o) => JSON.stringify(o).includes('sock-viewer'))).toHaveLength(0);

    await act(async () => {
      viewerPeer.connectionState = 'failed';
      viewerPeer.onconnectionstatechange?.();
    });
    expect(viewerPeer.closed).toBe(true);
  });

  it('keeps the older tab of a person connected, and closes both when they are away', async () => {
    await enterRoom(user);
    await waitFor(() => expect(offers()).toHaveLength(1));
    const older = open()[0];

    await emit(pool.room, 'participant:updated', {
      roomId: 'room-1',
      participant: maya({ socketId: 'sock-maya-new' }),
    });
    await emit(pool.room, 'webrtc:offer', offerFrom('sock-maya-new'));
    await waitFor(() => expect(sent(pool.room, 'webrtc:answer')).toHaveLength(1));
    expect(older.closed).toBe(false);
    expect(open()).toHaveLength(2);

    await emit(pool.room, 'participant:updated', {
      roomId: 'room-1',
      participant: maya({ socketId: null, connected: false }),
    });
    await waitFor(() => expect(open()).toHaveLength(0));
  });

  it('closes the peers when the person leaves the list', async () => {
    await enterRoom(user);
    await waitFor(() => expect(offers()).toHaveLength(1));

    await emit(pool.room, 'participant:left', { roomId: 'room-1', userId: 'user-2' });

    await waitFor(() => expect(open()).toHaveLength(0));
  });

  it('closes all its peers and offers again after its own drop', async () => {
    await enterRoom(user);
    await emit(pool.room, 'webrtc:offer', offerFrom('sock-viewer'));
    await waitFor(() => expect(sent(pool.room, 'webrtc:answer')).toHaveLength(1));
    const before = open();

    await dropAndReturn(pool.room);

    await waitFor(() => expect(before.every((peer) => peer.closed)).toBe(true));
    await waitFor(() => expect(open()).toHaveLength(1));
  });
});
