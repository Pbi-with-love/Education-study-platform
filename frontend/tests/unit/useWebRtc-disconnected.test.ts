import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TypedSocket } from '../../src/lib/socket';
import { useWebRtc } from '../../src/features/room/media/useWebRtc';
import { createFakeSocket } from '../helpers/fake-socket';

async function connectedPeer() {
  const socket = createFakeSocket();
  const localStreamRef = { current: null as MediaStream | null };
  const onPeerDisconnected = vi.fn();
  const view = renderHook(() =>
    useWebRtc({
      socket: socket as unknown as TypedSocket,
      roomId: 'room-1',
      localStreamRef,
      onRemoteStream: vi.fn(),
      onPeerDisconnected,
    }),
  );
  await act(async () => {
    await view.result.current.initiateOffer('peer-1');
  });
  const pc = view.result.current.peersRef.current.get('peer-1')!;
  // The offer was answered: the unanswered-offer timer of the hook does nothing.
  const state = pc as unknown as { connectionState: string };
  const change = (next: string) =>
    act(() => {
      state.connectionState = next;
      pc.onconnectionstatechange?.(new Event('connectionstatechange'));
    });
  return { view, pc, change, onPeerDisconnected };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useWebRtc: disconnected is a passing state', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the peer that recovers within 5 s', async () => {
    const { view, pc, change, onPeerDisconnected } = await connectedPeer();
    change('disconnected');
    await wait(4_000);
    change('connected');
    await wait(10_000);
    expect(view.result.current.peersRef.current.get('peer-1')).toBe(pc);
    expect(onPeerDisconnected).not.toHaveBeenCalled();
  });

  it('gives a second drop its own 5 s', async () => {
    const { change, onPeerDisconnected } = await connectedPeer();
    change('disconnected');
    await wait(4_000);
    change('connected');
    change('disconnected');
    await wait(4_999);
    expect(onPeerDisconnected).not.toHaveBeenCalled();
    await wait(1);
    expect(onPeerDisconnected).toHaveBeenCalledTimes(1);
  });

  it('closes the peer that does not recover after 5 s, not before', async () => {
    const { view, change, onPeerDisconnected } = await connectedPeer();
    change('disconnected');
    await wait(4_999);
    expect(view.result.current.peersRef.current.has('peer-1')).toBe(true);
    await wait(1);
    expect(view.result.current.peersRef.current.has('peer-1')).toBe(false);
    expect(onPeerDisconnected).toHaveBeenCalledExactlyOnceWith('peer-1');
  });

  it('closes at once on failed, and only once', async () => {
    const { view, change, onPeerDisconnected } = await connectedPeer();
    change('disconnected');
    change('failed');
    expect(view.result.current.peersRef.current.has('peer-1')).toBe(false);
    await wait(10_000);
    expect(onPeerDisconnected).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a peer that is gone meanwhile', async () => {
    const { view, change, onPeerDisconnected } = await connectedPeer();
    change('disconnected');
    act(() => view.result.current.closePeer('peer-1'));
    await act(async () => {
      await view.result.current.initiateOffer('peer-1');
    });
    const next = view.result.current.peersRef.current.get('peer-1');
    await wait(5_000);
    expect(onPeerDisconnected).not.toHaveBeenCalled();
    expect(view.result.current.peersRef.current.get('peer-1')).toBe(next);
  });
});
