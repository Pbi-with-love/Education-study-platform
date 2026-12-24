import React from 'react';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import { render } from '../helpers/render';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveParticipant, RoomSnapshot } from '@nexus/contracts';
import type { TypedSocket } from '../../src/lib/socket';
import { VideoTile } from '../../src/features/room/components/VideoTile';
import { useWebRtc } from '../../src/features/room/media/useWebRtc';
import { createRoomConnection } from '../../src/features/room/state/roomConnection';
import {
  initialRoomState,
  roomReducer,
  type RoomState,
} from '../../src/features/room/state/roomReducer';
import { refreshSession, setAccessToken } from '../../src/lib/http';
import { createFakeSocket } from '../helpers/fake-socket';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureHistoryRoom,
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherLiveParticipant,
  fixturePublicRoom,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';

const appFakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => appFakeSocket,
}));

import StudyRoom from '../helpers/room';
import { enterThroughPreview, PREVIEW_MARKER } from '../helpers/entry';

function makeLiveState(): RoomState {
  const started = roomReducer(initialRoomState, {
    type: 'STAY_START',
    room: fixturePublicRoom,
    sessionId: 'session-1',
    myUserId: fixtureUser.id,
    isLurking: false,
  });
  return roomReducer(started, {
    type: 'SNAPSHOT_APPLIED',
    snapshot: fixtureSnapshot,
    receivedAt: fixtureSnapshot.serverTime,
  });
}

describe('Spec 022 Review Round 1', () => {
  afterEach(() => {
    vi.useRealTimers();
    setAccessToken(null);
  });

  it('1. roomConnection: return refused with INTERNAL or RATE_LIMITED retries room:join while socket stays connected, and does not double-join when already live', async () => {
    vi.useFakeTimers();
    const fakeSocket = createFakeSocket();
    let token = 'tok-1';
    const snapshots: RoomSnapshot[] = [];

    const conn = createRoomConnection({
      getSocket: () => fakeSocket as unknown as TypedSocket,
      refreshSession: vi.fn(async () => {
        token = 'tok-2';
        return { accessToken: token };
      }),
      getAccessToken: () => token,
      now: () => fixtureSnapshot.serverTime,
      onDispatch: () => {},
      onEnded: () => {},
      onToast: () => {},
      onSnapshotApplied: (s) => snapshots.push(s),
      getJoinParams: () => ({
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        lurk: false,
        mediaState: { isMicOn: false, isCameraOn: false },
        status: 'reading',
      }),
    });

    conn.start();
    fakeSocket.answerJoin(fixtureSnapshot);
    expect(snapshots).toHaveLength(1);

    // Drop and reconnect
    fakeSocket.connected = false;
    fakeSocket.trigger('disconnect', 'transport close');
    await vi.advanceTimersByTimeAsync(0);
    expect(fakeSocket.connected).toBe(true);
    expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(2);

    // Server refuses return with INTERNAL while socket remains connected
    fakeSocket.answerLastAck('room:join', {
      ok: false,
      code: 'INTERNAL',
      message: 'Temporary error',
    });
    expect(fakeSocket.connected).toBe(true);

    // After 1 s, room:join MUST be sent again even though socket is already connected
    await vi.advanceTimersByTimeAsync(1000);
    expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(3);

    // Refuse again with RATE_LIMITED -> after 1 s, room:join MUST be sent again
    fakeSocket.answerLastAck('room:join', {
      ok: false,
      code: 'RATE_LIMITED',
      message: 'Slow down',
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(4);

    // Answer join -> live
    fakeSocket.answerJoin(fixtureSnapshot);
    expect(snapshots).toHaveLength(2);

    // Triggering online while already live does not emit a duplicate room:join
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(4);

    conn.stop();
  });

  it('2. roomReducer: ignores late participant:updated for an unknown user when connected is false', () => {
    let state = makeLiveState();
    // Maya leaves
    state = roomReducer(state, {
      type: 'EVENT_PARTICIPANT_LEFT',
      payload: { roomId: fixturePublicRoom.id, userId: fixtureOtherLiveParticipant.userId },
    });
    expect(state.participants.some((p) => p.userId === fixtureOtherLiveParticipant.userId)).toBe(false);

    // Late participant:updated arrives with connected: false -> must NOT bring Maya back
    const afterLate = roomReducer(state, {
      type: 'EVENT_PARTICIPANT_UPDATED',
      payload: {
        roomId: fixturePublicRoom.id,
        participant: {
          ...fixtureOtherLiveParticipant,
          connected: false,
          socketId: null,
        },
      },
    });
    expect(afterLate.participants.some((p) => p.userId === fixtureOtherLiveParticipant.userId)).toBe(
      false,
    );
  });

  it('4. VideoTile: keeps a single media element with srcObject attached when camera is off or toggled', () => {
    const fakeStream = { id: 'remote-stream-1' } as unknown as MediaStream;

    const { container, rerender } = render(
      <VideoTile
        label="Maya Chen"
        stream={fakeStream}
        isCameraOn={false}
        isMicOn={true}
        avatarUrl={null}
        status="coding"
      />,
    );

    const videosOff = container.querySelectorAll('video');
    expect(videosOff).toHaveLength(1);
    expect((videosOff[0] as HTMLVideoElement).srcObject).toBe(fakeStream);

    // Toggle camera on -> same single video element with stream attached
    rerender(
      <VideoTile
        label="Maya Chen"
        stream={fakeStream}
        isCameraOn={true}
        isMicOn={true}
        avatarUrl={null}
        status="coding"
      />,
    );
    const videosOn = container.querySelectorAll('video');
    expect(videosOn).toHaveLength(1);
    expect((videosOn[0] as HTMLVideoElement).srcObject).toBe(fakeStream);

    // Toggle camera back off -> still keeps media element with stream attached
    rerender(
      <VideoTile
        label="Maya Chen"
        stream={fakeStream}
        isCameraOn={false}
        isMicOn={true}
        avatarUrl={null}
        status="coding"
      />,
    );
    const videosOffAgain = container.querySelectorAll('video');
    expect(videosOffAgain).toHaveLength(1);
    expect((videosOffAgain[0] as HTMLVideoElement).srcObject).toBe(fakeStream);
  });

  it('5. useWebRtc: late ICE candidate without an existing peer does not create an empty peer or block 3 s repair', async () => {
    vi.useFakeTimers();
    const fakeSocket = createFakeSocket();
    fakeSocket.id = 'sock-me';
    const participants: LiveParticipant[] = [
      { ...fixtureOtherLiveParticipant, socketId: 'sock-peer-2', connected: true },
    ];

    const { result } = renderHook(() =>
      useWebRtc({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        localStreamRef: { current: null },
        onRemoteStream: vi.fn(),
        onPeerDisconnected: vi.fn(),
        participants,
        myUserId: fixtureUser.id,
      }),
    );

    // Late ICE candidate arrives before any peer exists (e.g. offer was lost)
    await act(async () => {
      fakeSocket.trigger('webrtc:ice-candidate', {
        roomId: 'room-1',
        sourceSocketId: 'sock-peer-2',
        candidate: { candidate: 'late-cand' },
      });
    });

    // Must NOT have created an empty peer
    expect(result.current.peersRef.current.has('sock-peer-2')).toBe(false);

    // 3 s repair timer MUST still fire and send an offer
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(1);
  });

  it('6. RoomProvider: late camera stream from cancelled room A join stops only A stream and keeps room B camera alive', async () => {
    const user = userEvent.setup();
    appFakeSocket.reset();
    setAccessToken('tok-media-race');

    const stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
      'POST /api/rooms/room-1/leave': { status: 200, body: { ok: true, message: 'Left.' } },
      'POST /api/rooms/room-2/join': {
        status: 200,
        body: { ...fixtureJoinResponse, room: fixtureHistoryRoom, sessionId: 'session-2' },
      },
      'POST /api/rooms/room-2/leave': { status: 200, body: { ok: true, message: 'Left.' } },
    });

    const trackA = { enabled: true, stop: vi.fn() };
    const streamA = {
      getTracks: () => [trackA],
      getAudioTracks: () => [trackA],
      getVideoTracks: () => [],
    } as unknown as MediaStream;

    const trackB = { enabled: true, stop: vi.fn() };
    const streamB = {
      getTracks: () => [trackB],
      getAudioTracks: () => [trackB],
      getVideoTracks: () => [],
    } as unknown as MediaStream;

    let resolveMediaA!: (s: MediaStream) => void;
    let callCount = 0;
    const origGetUserMedia = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = vi.fn(() => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise<MediaStream>((resolve) => {
          resolveMediaA = resolve;
        });
      }
      return Promise.resolve(streamB);
    });

    try {
      render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);
      expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();

      // Choose the microphone on the preview and join room A: the prompt comes after its snapshot
      await user.click(await screen.findByRole('button', { name: /^Join room$/i }));
      await screen.findByText(PREVIEW_MARKER);
      await user.click(screen.getByRole('switch', { name: 'Microphone' }));
      await enterThroughPreview(user);
      await waitFor(() =>
        expect(appFakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true),
      );
      await act(async () => {
        appFakeSocket.answerJoin(fixtureSnapshot);
      });
      await waitFor(() => expect(callCount).toBe(1));

      // Leave A while its prompt is open, then enter room B -> gets stream B
      await user.click(screen.getByRole('button', { name: /^Leave$/i }));
      appFakeSocket.emitted.length = 0;
      await user.click(await screen.findByRole('button', { name: /^Rejoin room$/i }));
      await waitFor(() =>
        expect(appFakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true),
      );
      await act(async () => {
        appFakeSocket.answerJoin({
          ...fixtureSnapshot,
          roomId: fixtureHistoryRoom.id,
          sessionId: 'session-2',
        });
      });
      await waitFor(() => expect(callCount).toBe(2));

      // Now room A's getUserMedia resolves late
      await act(async () => {
        resolveMediaA(streamA);
        await Promise.resolve();
      });

      expect(trackA.stop).toHaveBeenCalledTimes(1);
      expect(trackB.stop).not.toHaveBeenCalled();
    } finally {
      navigator.mediaDevices.getUserMedia = origGetUserMedia;
      window.localStorage.clear();
      stub.restore();
    }
  });

  it('7. refreshSession: aborts a hanging request after 5 s as a network error (no 401/403 status) so next attempt can run', async () => {
    vi.useFakeTimers();
    const originalFetch = globalThis.fetch;

    let abortedSignal: AbortSignal | undefined;
    let callNum = 0;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      callNum += 1;
      if (callNum === 1) {
        abortedSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted.');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ok: true, accessToken: 'recovered-tok', user: fixtureUser }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }) as typeof fetch;

    try {
      const p1 = refreshSession();
      const caughtPromise = p1.catch((e: Error & { status?: number }) => e);

      await vi.advanceTimersByTimeAsync(5000);
      const caught = await caughtPromise;

      expect(abortedSignal?.aborted).toBe(true);
      expect(caught).toBeInstanceOf(Error);
      if (caught instanceof Error) {
        expect(caught.status).toBeUndefined();
      }

      // Next attempt succeeds cleanly (lock/promise released)
      const res = await refreshSession();
      expect(res.accessToken).toBe('recovered-tok');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
