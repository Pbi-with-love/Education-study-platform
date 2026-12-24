import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveParticipant } from '@nexus/contracts';
import type { TypedSocket } from '../../src/lib/socket';
import { useWebRtc } from '../../src/features/room/media/useWebRtc';
import { createFakeSocket } from '../helpers/fake-socket';

function makeLive(userId: string, socketId: string | null, connected = true): LiveParticipant {
  return {
    userId,
    username: userId,
    displayName: userId,
    avatarUrl: null,
    headline: null,
    level: 1,
    role: 'member',
    connected,
    socketId,
    isMicOn: false,
    isCameraOn: false,
    isScreenSharing: false,
    status: 'reading',
  };
}

describe('features/room/media/useWebRtc repair and glare', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('rebuilds all peer connections after a snapshot', async () => {
    const fakeSocket = createFakeSocket();
    fakeSocket.id = 'sock-me';
    const localStreamRef = { current: null as MediaStream | null };
    const onRemoteStream = vi.fn();
    const onPeerDisconnected = vi.fn();

    const { result } = renderHook(() =>
      useWebRtc({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        localStreamRef,
        onRemoteStream,
        onPeerDisconnected,
      }),
    );

    await act(async () => {
      await result.current.initiateOffer('sock-old');
    });
    const oldPc = result.current.peersRef.current.get('sock-old')!;
    const closeSpy = vi.spyOn(oldPc, 'close');

    await act(async () => {
      await result.current.rebuildForSnapshot(['sock-new-1', 'sock-new-2']);
    });

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(result.current.peersRef.current.has('sock-old')).toBe(false);
    expect(result.current.peersRef.current.has('sock-new-1')).toBe(true);
    expect(result.current.peersRef.current.has('sock-new-2')).toBe(true);
    const offers = fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer');
    expect(offers.map((o) => (o.args[0] as { targetSocketId: string }).targetSocketId)).toEqual([
      'sock-old',
      'sock-new-1',
      'sock-new-2',
    ]);
  });

  it('offers after 3 s when a connected participant has no peer (repair / closed newer tab)', async () => {
    const fakeSocket = createFakeSocket();
    fakeSocket.id = 'sock-me';
    const localStreamRef = { current: null as MediaStream | null };

    const participants = [makeLive('user-2', 'sock-peer-2', true)];

    const { result } = renderHook(
      ({ list }) =>
        useWebRtc({
          socket: fakeSocket as unknown as TypedSocket,
          roomId: 'room-1',
          localStreamRef,
          onRemoteStream: vi.fn(),
          onPeerDisconnected: vi.fn(),
          participants: list,
          myUserId: 'user-1',
        }),
      { initialProps: { list: participants } },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2999);
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(1);
    expect(result.current.peersRef.current.has('sock-peer-2')).toBe(true);
  });

  it('glare: smaller own socketId ignores incoming offer; larger own socketId accepts it', async () => {
    // Case 1: smaller own socketId ('sock-a' < 'sock-z') -> ignores incoming offer
    const sockSmall = createFakeSocket();
    sockSmall.id = 'sock-a';
    const { result: resSmall } = renderHook(() =>
      useWebRtc({
        socket: sockSmall as unknown as TypedSocket,
        roomId: 'room-1',
        localStreamRef: { current: null },
        onRemoteStream: vi.fn(),
        onPeerDisconnected: vi.fn(),
      }),
    );

    await act(async () => {
      await resSmall.current.initiateOffer('sock-z');
    });
    const pcSmall = resSmall.current.peersRef.current.get('sock-z')!;
    (pcSmall as unknown as { signalingState: string }).signalingState = 'have-local-offer';

    await act(async () => {
      sockSmall.trigger('webrtc:offer', {
        roomId: 'room-1',
        sourceSocketId: 'sock-z',
        description: { type: 'offer', sdp: 'remote-offer' },
      });
    });
    expect(sockSmall.emitted.filter((e) => e.event === 'webrtc:answer')).toHaveLength(0);

    // Case 2: larger own socketId ('sock-z' > 'sock-a') -> accepts incoming offer
    const sockLarge = createFakeSocket();
    sockLarge.id = 'sock-z';
    const { result: resLarge } = renderHook(() =>
      useWebRtc({
        socket: sockLarge as unknown as TypedSocket,
        roomId: 'room-1',
        localStreamRef: { current: null },
        onRemoteStream: vi.fn(),
        onPeerDisconnected: vi.fn(),
      }),
    );

    await act(async () => {
      await resLarge.current.initiateOffer('sock-a');
    });
    const pcLarge = resLarge.current.peersRef.current.get('sock-a')!;
    (pcLarge as unknown as { signalingState: string }).signalingState = 'have-local-offer';

    await act(async () => {
      sockLarge.trigger('webrtc:offer', {
        roomId: 'room-1',
        sourceSocketId: 'sock-a',
        description: { type: 'offer', sdp: 'remote-offer' },
      });
    });
    expect(sockLarge.emitted.filter((e) => e.event === 'webrtc:answer')).toHaveLength(1);
  });

  it('a failed peer closes only the peer, clears stream callback, and does not remove the participant tile', async () => {
    const fakeSocket = createFakeSocket();
    fakeSocket.id = 'sock-me';
    const onPeerDisconnected = vi.fn();
    const participants = [makeLive('user-2', 'sock-peer-2', true)];

    const { result } = renderHook(() =>
      useWebRtc({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        localStreamRef: { current: null },
        onRemoteStream: vi.fn(),
        onPeerDisconnected,
        participants,
        myUserId: 'user-1',
      }),
    );

    await act(async () => {
      await result.current.initiateOffer('sock-peer-2');
    });
    const pc = result.current.peersRef.current.get('sock-peer-2')!;

    act(() => {
      (pc as unknown as { connectionState: string }).connectionState = 'failed';
      pc.onconnectionstatechange?.(new Event('connectionstatechange'));
    });

    expect(result.current.peersRef.current.has('sock-peer-2')).toBe(false);
    expect(onPeerDisconnected).toHaveBeenCalledWith('sock-peer-2');
    // Participant is still in list, so after 3 s a repair offer is sent
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(2);
  });
});
