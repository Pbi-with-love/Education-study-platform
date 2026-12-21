import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TypedSocket } from '../../src/types/socket';
import { useWebRtc } from '../../src/features/study-room/hooks/useWebRtc';
import { createFakeSocket } from '../helpers/fake-socket';

describe('hooks/useWebRtc', () => {
  it('creates offers, handles signaling, tracks remote streams, and cleans up peers and listeners', async () => {
    const fakeSocket = createFakeSocket();
    const localStreamRef = { current: null as MediaStream | null };
    const onRemoteStream = vi.fn();
    const onPeerDisconnected = vi.fn();

    const { result, unmount } = renderHook(() =>
      useWebRtc({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        localStreamRef,
        onRemoteStream,
        onPeerDisconnected,
      }),
    );

    expect(fakeSocket.totalListenerCount()).toBe(3);

    await act(async () => {
      await result.current.initiateOffer('peer-1');
    });

    expect(result.current.peersRef.current.has('peer-1')).toBe(true);
    expect(fakeSocket.emitted[0]).toEqual({
      event: 'webrtc:offer',
      args: [
        {
          roomId: 'room-1',
          targetSocketId: 'peer-1',
          description: { type: 'offer', sdp: 'fake-offer-sdp' },
        },
      ],
    });

    await act(async () => {
      fakeSocket.trigger('webrtc:offer', {
        roomId: 'room-1',
        sourceSocketId: 'peer-2',
        description: { type: 'offer', sdp: 'remote-offer' },
      });
    });

    expect(result.current.peersRef.current.has('peer-2')).toBe(true);
    expect(fakeSocket.emitted[1]).toEqual({
      event: 'webrtc:answer',
      args: [
        {
          roomId: 'room-1',
          targetSocketId: 'peer-2',
          description: { type: 'answer', sdp: 'fake-answer-sdp' },
        },
      ],
    });

    await act(async () => {
      fakeSocket.trigger('webrtc:answer', {
        roomId: 'room-1',
        sourceSocketId: 'peer-1',
        description: { type: 'answer', sdp: 'remote-answer' },
      });
      fakeSocket.trigger('webrtc:ice-candidate', {
        roomId: 'room-1',
        sourceSocketId: 'peer-1',
        candidate: { candidate: 'cand-1' },
      });
    });

    const pc1 = result.current.peersRef.current.get('peer-1')!;
    const fakeStream = {} as MediaStream;
    act(() => {
      pc1.ontrack?.({ streams: [fakeStream] } as unknown as RTCTrackEvent);
    });
    expect(onRemoteStream).toHaveBeenCalledWith('peer-1', fakeStream);

    act(() => {
      (pc1 as unknown as { connectionState: string }).connectionState = 'disconnected';
      pc1.onconnectionstatechange?.(new Event('connectionstatechange'));
    });
    expect(onPeerDisconnected).toHaveBeenCalledWith('peer-1');
    expect(result.current.peersRef.current.has('peer-1')).toBe(false);

    unmount();
    expect(result.current.peersRef.current.size).toBe(0);
    expect(fakeSocket.totalListenerCount()).toBe(0);
  });
});
