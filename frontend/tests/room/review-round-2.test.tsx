import React from 'react';
import { act, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TypedSocket } from '../../src/lib/socket';
import { useWebRtc } from '../../src/features/room/media/useWebRtc';
import { setAccessToken } from '../../src/lib/http';
import { createFakeSocket } from '../helpers/fake-socket';
import {
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureOnboarding,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

const appFakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => appFakeSocket,
}));

import App from '../../src/App';

describe('Spec 022 Review Round 2', () => {
  afterEach(() => {
    vi.useRealTimers();
    setAccessToken(null);
  });

  it('1. useWebRtc: smaller own socket id with unanswered offer and ignored remote offer retries after 3 s, and sends nothing after room ends', async () => {
    vi.useFakeTimers();
    const fakeSocket = createFakeSocket();
    fakeSocket.id = 'sock-a';

    const { result, unmount } = renderHook(() =>
      useWebRtc({
        socket: fakeSocket as unknown as TypedSocket,
        roomId: 'room-1',
        localStreamRef: { current: null },
        onRemoteStream: vi.fn(),
        onPeerDisconnected: vi.fn(),
      }),
    );

    // Joiner (smaller id) sends offer, stays in have-local-offer (offer lost, no answer)
    await act(async () => {
      await result.current.initiateOffer('sock-z');
    });
    const firstPc = result.current.peersRef.current.get('sock-z')!;
    (firstPc as unknown as { signalingState: string }).signalingState = 'have-local-offer';
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(1);

    // Remote side (larger id) sends its own offer -> ignored because sock-a < sock-z
    await act(async () => {
      fakeSocket.trigger('webrtc:offer', {
        roomId: 'room-1',
        sourceSocketId: 'sock-z',
        description: { type: 'offer', sdp: 'remote-offer' },
      });
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:answer')).toHaveLength(0);

    // Before 3 s: no second offer yet
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2999);
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(1);

    // At 3 s: unanswered peer is closed and a second offer goes out
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(2);

    const secondPc = result.current.peersRef.current.get('sock-z')!;
    expect(secondPc).not.toBe(firstPc);
    (secondPc as unknown as { signalingState: string }).signalingState = 'have-local-offer';

    // End the room (teardownPeers + unmount) -> no further offer goes out after 3 s
    act(() => {
      result.current.teardownPeers();
    });
    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(2);
  });

  it('2. page load: refresh answering after 8 s finishes logged in instead of aborting at 5 s', async () => {
    vi.useFakeTimers();
    window.history.pushState(null, '', '/explore');

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const pathname = new URL(url, 'http://127.0.0.1:4000').pathname;

      if (pathname === '/api/auth/refresh') {
        return new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve(
              new Response(
                JSON.stringify({ ok: true, accessToken: 'slow-load-tok', user: fixtureUser }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }, 8_000);

          init?.signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            const err = new Error('The operation was aborted.');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }

      const json = (body: unknown) =>
        Promise.resolve(
          new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );

      if (pathname === '/api/auth/me') return json({ ok: true, user: fixtureUser });
      if (pathname === '/api/rooms') return json(fixtureLobby);
      if (pathname === '/api/topics/trending') return json(fixtureTrendingTopics);
      if (pathname === '/api/rooms/knowledge-feed') return json(fixtureKnowledgeFeed);
      if (pathname === '/api/users/last-session') return json(fixtureLastSession);
      if (pathname === '/api/users/metrics') return json(fixtureUserMetrics);
      if (pathname === '/api/users/achievements') return json(fixtureUserAchievements);
      if (pathname === '/api/users/profile') return json(fixtureUserProfile);
      if (pathname === '/api/users/skill-tree') return json(fixtureSkillTree);
      if (pathname === '/api/users/feed') return json(fixtureUserFeed);
      if (pathname === '/api/users/onboarding') return json(fixtureOnboarding);
      if (pathname === '/api/notifications') return json({ ok: true, notifications: [], unread: 0, hasMore: false });
      return json({ ok: true });
    }) as typeof fetch;

    try {
      render(<App />);
      expect(screen.getByText('Restoring your session...')).toBeInTheDocument();

      // Advance past 5 s (should NOT abort) and past 8 s (refresh resolves)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(8_100);
      });

      expect(screen.getByText('Explore the Network')).toBeInTheDocument();
      expect(window.location.pathname).toBe('/explore');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
