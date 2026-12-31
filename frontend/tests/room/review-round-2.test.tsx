import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
