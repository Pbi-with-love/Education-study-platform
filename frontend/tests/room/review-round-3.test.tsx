import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveParticipant } from '@nexus/contracts';
import type { TypedSocket } from '../../src/lib/socket';
import { useWebRtc } from '../../src/features/room/media/useWebRtc';
import { setAccessToken } from '../../src/lib/http';
import { restoreSession } from '../../src/services/authService';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureOtherLiveParticipant, fixtureUser } from '../helpers/fixtures';

describe('Spec 022 Review Round 3', () => {
  afterEach(() => {
    vi.useRealTimers();
    setAccessToken(null);
  });

  it('1. useWebRtc: emits no offer and creates no new peer while isLive is false over 30 s, and rebuilds once after return', async () => {
    vi.useFakeTimers();
    const fakeSocket = createFakeSocket();
    fakeSocket.id = 'sock-a';

    const participants: LiveParticipant[] = [
      { ...fixtureOtherLiveParticipant, userId: 'user-2', socketId: 'sock-peer-2', connected: true },
      { ...fixtureOtherLiveParticipant, userId: 'user-3', socketId: 'sock-peer-3', connected: true },
    ];

    const localStreamRef = { current: null };

    const { result, rerender } = renderHook(
      ({ isLive }: { isLive: boolean }) =>
        useWebRtc({
          socket: fakeSocket as unknown as TypedSocket,
          roomId: 'room-1',
          localStreamRef,
          onRemoteStream: vi.fn(),
          onPeerDisconnected: vi.fn(),
          participants,
          myUserId: fixtureUser.id,
          isLive,
        }),
      { initialProps: { isLive: true } },
    );

    // Start an unanswered offer to sock-peer-2 (arms offer timer); sock-peer-3 has a 3 s repair timer
    await act(async () => {
      await result.current.initiateOffer('sock-peer-2');
    });
    const initialPc = result.current.peersRef.current.get('sock-peer-2')!;
    (initialPc as unknown as { signalingState: string }).signalingState = 'have-local-offer';
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(1);

    // Connection drops -> isLive becomes false
    rerender({ isLive: false });

    // Over 30 s of outage: no new peer and no offer emitted
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(1);
    expect(result.current.peersRef.current.get('sock-peer-2')).toBe(initialPc);
    expect(result.current.peersRef.current.has('sock-peer-3')).toBe(false);

    // Return: snapshot applied -> isLive becomes true and peers are rebuilt once
    rerender({ isLive: true });
    await act(async () => {
      await result.current.rebuildForSnapshot(['sock-peer-2', 'sock-peer-3']);
    });

    const offersAfterReturn = fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer').slice(1);
    expect(offersAfterReturn).toHaveLength(2);
    expect(
      offersAfterReturn.map((e) => (e.args[0] as { targetSocketId: string }).targetSocketId),
    ).toEqual(['sock-peer-2', 'sock-peer-3']);
    expect(result.current.peersRef.current.has('sock-peer-2')).toBe(true);
    expect(result.current.peersRef.current.has('sock-peer-3')).toBe(true);
  });

  it('2. restoreSession: page-load refresh aborts before 10 s (below the server 10 s grace)', async () => {
    vi.useFakeTimers();
    const originalFetch = globalThis.fetch;

    let abortedSignal: AbortSignal | undefined;
    globalThis.fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      abortedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as typeof fetch;

    try {
      const p = restoreSession();
      const settled = p.then(
        () => ({ ok: true as const }),
        (err: Error) => ({ ok: false as const, err }),
      );

      // Must abort before 10 s (at 9 s)
      await vi.advanceTimersByTimeAsync(9_500);
      const outcome = await settled;

      expect(abortedSignal?.aborted).toBe(true);
      expect(outcome.ok).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
