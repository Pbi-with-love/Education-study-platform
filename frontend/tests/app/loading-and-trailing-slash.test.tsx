import React from 'react';
import { MemoryRouter } from 'react-router';
import { act, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import App from '../../src/App';
import Dashboard from '../../src/pages/Dashboard';
import Explore from '../../src/pages/Explore';
import Profile from '../../src/pages/Profile';
import { setAccessToken } from '../../src/lib/http';
import { render } from '../helpers/render';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

describe('app/loading-and-trailing-slash', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('review-tok');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'review-tok', user: fixtureUser },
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
    setAccessToken(null);
    stub.restore();
  });

  it('Dashboard keeps showing the loading spinner until all initial queries settle', async () => {
    let resolveMetrics!: (value: { status: number; body: unknown }) => void;
    stub.setRoute(
      'GET',
      '/api/users/metrics',
      () =>
        new Promise((resolve) => {
          resolveMetrics = resolve;
        }),
    );

    // Let the fast queries (achievements, profile, skill-tree) settle while metrics is pending
    await act(async () => { render(<Dashboard currentUser={fixtureUser} />); });
    await waitFor(() => expect(resolveMetrics).toBeTypeOf('function'));
    expect(screen.queryByText('0 min')).not.toBeInTheDocument();
    expect(screen.queryByText('6 h')).not.toBeInTheDocument();

    resolveMetrics({ status: 200, body: fixtureUserMetrics });

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(await screen.findByText('6 h')).toBeInTheDocument();
  });

  it('Explore keeps showing the loading spinner until all initial queries settle', async () => {
    let resolveRooms!: (value: { status: number; body: unknown }) => void;
    stub.setRoute(
      'GET',
      '/api/rooms',
      () =>
        new Promise((resolve) => {
          resolveRooms = resolve;
        }),
    );

    // Let topics and knowledge-feed settle while rooms is still pending
    await act(async () => { render(<Explore />); });
    await waitFor(() => expect(resolveRooms).toBeTypeOf('function'));
    expect(screen.queryByText('Explore the Network')).not.toBeInTheDocument();

    resolveRooms({ status: 200, body: fixtureLobby });

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();
  });

  it('Profile keeps showing the loading spinner until all initial queries settle', async () => {
    let resolveProfile!: (value: { status: number; body: unknown }) => void;
    stub.setRoute(
      'GET',
      '/api/users/profile',
      () =>
        new Promise((resolve) => {
          resolveProfile = resolve;
        }),
    );

    // Let skills, achievements, feed settle while profile is still pending
    await act(async () => { render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter }); });
    await waitFor(() => expect(resolveProfile).toBeTypeOf('function'));
    expect(screen.queryByRole('button', { name: /Edit Neural Profile/i })).not.toBeInTheDocument();

    resolveProfile({ status: 200, body: fixtureUserProfile });

    expect(await screen.findByRole('button', { name: /Edit Neural Profile/i })).toBeInTheDocument();
    expect(screen.getByText('Distributed Systems Learner')).toBeInTheDocument();
  });

  it('preserves Sidebar, Topbar, title, and ?q= search on /explore/ and /Explore', async () => {
    window.history.pushState(null, '', '/explore/?q=Graph');
    const { unmount } = rtlRender(<App />);

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Network Explorer' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search topics or rooms...')).toHaveValue('Graph');
    unmount();

    window.history.pushState(null, '', '/Explore');
    rtlRender(<App />);

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Network Explorer' })).toBeInTheDocument();
  });

  it('preserves Sidebar and Topbar frame on /dashboard/ and /Profile/', async () => {
    window.history.pushState(null, '', '/dashboard/');
    const { unmount } = rtlRender(<App />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Performance Dashboard' })).toBeInTheDocument();
    unmount();

    window.history.pushState(null, '', '/Profile/');
    rtlRender(<App />);

    expect(await screen.findByRole('button', { name: /Edit Neural Profile/i })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Neural Profile' })).toBeInTheDocument();
  });

  it('opens register mode on /register/ and /Register', async () => {
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, message: 'No session.' },
    });

    window.history.pushState(null, '', '/register/');
    const { unmount } = rtlRender(<App />);

    expect(await screen.findByText('Create your account')).toBeInTheDocument();
    unmount();

    window.history.pushState(null, '', '/Register');
    rtlRender(<App />);

    expect(await screen.findByText('Create your account')).toBeInTheDocument();
  });
});
