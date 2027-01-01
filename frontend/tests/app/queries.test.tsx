import React from 'react';
import { MemoryRouter } from 'react-router';
import { act, render as rtlRender, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import App from '../../src/App';
import Explore from '../../src/pages/Explore';
import Profile from '../../src/pages/Profile';
import { setAccessToken } from '../../src/lib/http';
import { render } from '../helpers/render';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixturePublicRoom,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

describe('app/queries', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('queries-tok');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'queries-tok', user: fixtureUser },
      },
      'GET /api/auth/me': { status: 200, body: { ok: true, user: fixtureUser } },
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
      'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
      'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
      'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
      'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
      'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
      'GET /api/users/feed': { status: 200, body: fixtureUserFeed },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    setAccessToken(null);
    stub.restore();
  });

  it('refetches Dashboard metrics on return and on tab visibilitychange without reload', async () => {
    const user = userEvent.setup();
    window.history.pushState(null, '', '/dashboard');
    rtlRender(<App />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(await screen.findByText('6 h')).toBeInTheDocument();

    // Navigate away to Explore
    await user.click(screen.getAllByRole('button', { name: /Explore/i })[0]);
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();

    // Update metrics on server
    stub.setRoute('GET', '/api/users/metrics', {
      status: 200,
      body: { ...fixtureUserMetrics, totalMinutes: 540 },
    });

    // Return to Dashboard -> refetches and shows 9 h
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('9 h')).toBeInTheDocument();

    // Update metrics again and simulate tab refocus via visibilitychange
    stub.setRoute('GET', '/api/users/metrics', {
      status: 200,
      body: { ...fixtureUserMetrics, totalMinutes: 720 },
    });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    });

    expect(await screen.findByText('12 h')).toBeInTheDocument();
  });

  it('polls Explore every 5 seconds while keeping content on screen without flashing spinner', async () => {
    vi.useFakeTimers();

    render(<Explore />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('Explore the Network')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();

    const updatedRoom = {
      ...fixturePublicRoom,
      id: 'room-poll-2',
      title: 'Polled Algorithms Room',
      slug: 'polled-algorithms-room',
    };
    let resolvePoll!: (value: { status: number; body: unknown }) => void;
    stub.setRoute(
      'GET',
      '/api/rooms',
      () =>
        new Promise((resolve) => {
          resolvePoll = resolve;
        }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    // While polling refetch is in flight, existing content stays visible (no full-page spinner)
    expect(screen.getByText('Explore the Network')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();

    await act(async () => {
      resolvePoll({
        status: 200,
        body: { ...fixtureLobby, publicRooms: [fixturePublicRoom, updatedRoom] },
      });
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('Polled Algorithms Room')).toBeInTheDocument();
  });

  it('shows red error line on failed first load, and keeps existing data on failed refetch', async () => {
    // 1. Failed first load
    stub.setRoute('GET', '/api/rooms', { status: 500, body: { message: 'Server error' } });
    stub.setRoute('GET', '/api/topics/trending', { status: 500, body: { message: 'Server error' } });
    stub.setRoute('GET', '/api/rooms/knowledge-feed', {
      status: 500,
      body: { message: 'Server error' },
    });

    const { unmount } = render(<Explore />);

    expect(await screen.findByText('Failed to load explore data.')).toBeInTheDocument();
    expect(screen.getByText('Explore the Network')).toBeInTheDocument();
    unmount();

    // 2. Failed refetch keeps last data
    stub.setRoute('GET', '/api/rooms', { status: 200, body: fixtureLobby });
    stub.setRoute('GET', '/api/topics/trending', { status: 200, body: fixtureTrendingTopics });
    stub.setRoute('GET', '/api/rooms/knowledge-feed', { status: 200, body: fixtureKnowledgeFeed });

    render(<Explore />);
    expect(await screen.findByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();

    // Now fail subsequent fetches and trigger visibilitychange refocus
    stub.setRoute('GET', '/api/rooms', { status: 500, body: { message: 'Boom' } });
    stub.setRoute('GET', '/api/topics/trending', { status: 500, body: { message: 'Boom' } });
    stub.setRoute('GET', '/api/rooms/knowledge-feed', { status: 500, body: { message: 'Boom' } });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    });

    await waitFor(() => {
      expect(
        stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms?sort=for_you').length,
      ).toBeGreaterThanOrEqual(2);
    });

    // Last data remains visible
    expect(screen.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();
  });

  it('handles three parallel 401s with one refresh and one retry each (no Query retry)', async () => {
    stub.setRoute(
      'GET',
      '/api/rooms',
      { status: 401, body: { message: 'Expired' } },
      { status: 200, body: fixtureLobby },
    );
    stub.setRoute(
      'GET',
      '/api/topics/trending',
      { status: 401, body: { message: 'Expired' } },
      { status: 200, body: fixtureTrendingTopics },
    );
    stub.setRoute(
      'GET',
      '/api/rooms/knowledge-feed',
      { status: 401, body: { message: 'Expired' } },
      { status: 200, body: fixtureKnowledgeFeed },
    );

    render(<Explore />);

    expect(await screen.findByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();

    expect(
      stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/auth/refresh'),
    ).toHaveLength(1);
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms?sort=for_you'),
    ).toHaveLength(2);
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/topics/trending'),
    ).toHaveLength(2);
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms/knowledge-feed'),
    ).toHaveLength(2);
  });

  it('merges PUT /api/users/profile response into cache and shows updated headline', async () => {
    const user = userEvent.setup();
    stub.setRoute('PUT', '/api/users/profile', (req) => {
      const body = req.jsonBody as Record<string, string>;
      return {
        status: 200,
        body: {
          ok: true,
          user: {
            userId: fixtureUser.id,
            username: body.username,
            displayName: body.displayName,
            headline: body.headline,
            bio: body.bio,
            avatarUrl: fixtureUser.avatarUrl,
            level: fixtureUser.level,
            reputationScore: '240.00',
          },
        },
      };
    });

    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });
    expect(await screen.findByText('Distributed Systems Learner')).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /Edit Neural Profile/i }));
    const headlineInput = screen.getByPlaceholderText('Your headline');
    await user.clear(headlineInput);
    await user.type(headlineInput, 'Staff Systems Engineer');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));

    expect(await screen.findByText('Staff Systems Engineer')).toBeInTheDocument();
  });
});
