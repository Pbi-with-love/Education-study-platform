import React, { StrictMode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import App from '../../src/App';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

function buildDefaultRoutes(loggedIn = true) {
  return {
    'POST /api/auth/refresh': loggedIn
      ? { status: 200, body: { ok: true, accessToken: 'tok-1', user: fixtureUser } }
      : { status: 401, body: { ok: false, message: 'No refresh cookie.' } },
    'GET /api/auth/me': { status: 200, body: { ok: true, user: fixtureUser } },
    'POST /api/auth/login': {
      status: 200,
      body: { ok: true, accessToken: 'tok-login', user: fixtureUser },
    },
    'POST /api/auth/register': {
      status: 200,
      body: { ok: true, accessToken: 'tok-reg', user: fixtureUser },
    },
    'POST /api/auth/logout': { status: 200, body: { ok: true, message: 'Logged out.' } },
    'GET /api/rooms': { status: 200, body: fixtureLobby },
    'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
    'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
    'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
    'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
    'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
    'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
    'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
    'GET /api/users/feed': { status: 200, body: fixtureUserFeed },
  };
}

describe('app/routing', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken(null);
    stub = installFetchStub(buildDefaultRoutes(true));
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('shows restoring state before any route renders or redirects, then keeps path and query on F5', async () => {
    let resolveRefresh!: (value: { status: number; body: unknown }) => void;
    stub.setRoute(
      'POST',
      '/api/auth/refresh',
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    window.history.pushState(null, '', '/dashboard?x=1');
    render(<App />);

    expect(screen.getByText('Restoring your session...')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');
    expect(window.location.search).toBe('?x=1');
    expect(screen.queryByText('Weekly Wrap')).not.toBeInTheDocument();
    expect(screen.queryByText('Welcome back')).not.toBeInTheDocument();

    resolveRefresh({
      status: 200,
      body: { ok: true, accessToken: 'tok-restored', user: fixtureUser },
    });

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');
    expect(window.location.search).toBe('?x=1');
  });

  it('sends POST /api/auth/refresh once on initial mount even under StrictMode', async () => {
    window.history.pushState(null, '', '/explore');
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    const refreshCalls = stub.calls.filter(
      (c) => c.method === 'POST' && c.path === '/api/auth/refresh',
    );
    expect(refreshCalls).toHaveLength(1);
  });

  it('redirects guarded URL to /login (replace) when logged out and returns with query after login', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, message: 'No session.' },
    });

    window.history.pushState(null, '', '/dashboard?tab=focus');
    const historyLengthBefore = window.history.length;
    render(<App />);

    expect(await screen.findByText('Welcome back')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    expect(window.history.length).toBe(historyLengthBefore);

    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');
    expect(window.location.search).toBe('?tab=focus');
  });

  it('ignores ?next= on /login to prevent open redirects and lands on /explore', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, message: 'No session.' },
    });

    window.history.pushState(null, '', '/login?next=https://evil.example');
    render(<App />);

    expect(await screen.findByText('Welcome back')).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/explore');
  });

  it('redirects a logged-in user opening /login or /register to /explore', async () => {
    window.history.pushState(null, '', '/login');
    const { unmount } = render(<App />);

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/explore');
    unmount();

    window.history.pushState(null, '', '/register');
    render(<App />);

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/explore');
  });

  it('toggling Login/Register uses replace, keeps typed form values, and preserves return target', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, message: 'No session.' },
    });

    window.history.pushState(null, '', '/dashboard?tab=streak');
    render(<App />);

    expect(await screen.findByText('Welcome back')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/login');
    const historyLengthAtLogin = window.history.length;

    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');

    await user.click(screen.getByRole('tab', { name: /^Register$/i }));

    expect(await screen.findByText('Create your identity')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/register');
    expect(window.history.length).toBe(historyLengthAtLogin);
    expect(screen.getByPlaceholderText('you@example.com')).toHaveValue('alex@example.com');
    expect(screen.getByPlaceholderText('Minimum 8 characters')).toHaveValue('password123');

    await user.type(screen.getByPlaceholderText('alexrivera'), 'alexrivera');
    await user.type(screen.getByPlaceholderText('Alex Rivera'), 'Alex Rivera');
    await user.click(screen.getByRole('button', { name: /Create account/i }));
    await user.click(await screen.findByRole('button', { name: 'Skip for now' }));

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');
    expect(window.location.search).toBe('?tab=streak');
  });

  it('logs out directly to / with no stop at /login and clears query cache for the next user', async () => {
    const user = userEvent.setup();
    const visitedPaths: string[] = [];
    const origPush = window.history.pushState.bind(window.history);
    const origReplace = window.history.replaceState.bind(window.history);
    const pushSpy = vi.spyOn(window.history, 'pushState').mockImplementation((...args) => {
      if (typeof args[2] === 'string') visitedPaths.push(args[2]);
      return origPush(...args);
    });
    const replaceSpy = vi.spyOn(window.history, 'replaceState').mockImplementation((...args) => {
      if (typeof args[2] === 'string') visitedPaths.push(args[2]);
      return origReplace(...args);
    });

    try {
      window.history.pushState(null, '', '/dashboard');
      visitedPaths.length = 0;

      render(<App />);
      expect(await screen.findByText(/Welcome back, Alex Rivera/)).toBeInTheDocument();

      // Click Logout
      await user.click(screen.getByRole('button', { name: /^Logout$/i }));

      expect(await screen.findByText(/THE NEXUS OF/i)).toBeInTheDocument();
      expect(window.location.pathname).toBe('/');
      expect(visitedPaths.some((p) => p.startsWith('/login'))).toBe(false);

      // Prepare user 2 responses (slow metrics/profile to prove old cache isn't shown)
      let resolveUser2Profile!: (value: { status: number; body: unknown }) => void;
      stub.setRoute('POST', '/api/auth/login', {
        status: 200,
        body: { ok: true, accessToken: 'tok-user-2', user: fixtureOtherUser },
      });
      stub.setRoute(
        'GET',
        '/api/users/profile',
        () =>
          new Promise((resolve) => {
            resolveUser2Profile = resolve;
          }),
      );

      // Log in as user 2
      await user.click(screen.getAllByRole('button', { name: /^Login$/i })[0]);
      await user.type(screen.getByPlaceholderText('you@example.com'), 'maya@example.com');
      await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
      await user.click(screen.getByRole('button', { name: /Sign in/i }));
      expect(await screen.findByText('Explore the Network')).toBeInTheDocument();

      // Go to Dashboard — must NOT flash Alex Rivera from user 1's cache
      await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
      expect(screen.queryByText(/Welcome back, Alex Rivera/)).not.toBeInTheDocument();

      resolveUser2Profile({
        status: 200,
        body: {
          ...fixtureUserProfile,
          user: {
            ...fixtureUserProfile.user,
            id: fixtureOtherUser.id,
            username: fixtureOtherUser.username,
            displayName: fixtureOtherUser.displayName,
          },
        },
      });

      expect(await screen.findByText(/Welcome back, Maya Chen/)).toBeInTheDocument();
    } finally {
      pushSpy.mockRestore();
      replaceSpy.mockRestore();
    }
  });

  it('renders Page not found for unknown routes with a button back to /', async () => {
    const user = userEvent.setup();
    window.history.pushState(null, '', '/nope');
    render(<App />);

    expect(await screen.findByText(/Page not found/i)).toBeInTheDocument();
    const homeBtn = screen.getByRole('button', { name: /home|landing|back/i });
    await user.click(homeBtn);

    expect(await screen.findByText(/THE NEXUS OF/i)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
  });

  it('syncs Explore search with ?q=: restores on load, replaces on Explore, pushes from other pages, clears, and preserves caret when typing in the middle', async () => {
    const user = userEvent.setup();

    // 1. Restore ?q= on load
    window.history.pushState(null, '', '/explore?q=Graph');
    render(<App />);

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText('Search topics or rooms...') as HTMLInputElement;
    expect(searchInput.value).toBe('Graph');
    expect(screen.getByText(/Showing results for/i)).toBeInTheDocument();

    // 2. Typing on Explore uses replace (does not push history entries)
    const lengthOnExplore = window.history.length;
    await user.type(searchInput, 's');
    expect(searchInput.value).toBe('Graphs');
    expect(window.location.pathname).toBe('/explore');
    expect(window.location.search).toBe('?q=Graphs');
    expect(window.history.length).toBe(lengthOnExplore);

    // 3. Typing in the middle of the text loses no characters and does not jump caret to end
    searchInput.focus();
    searchInput.setSelectionRange(2, 2);
    await user.keyboard('XY');
    expect(searchInput.value).toBe('GrXYaphs');
    expect(searchInput.selectionStart).toBe(4);
    expect(window.location.search).toBe('?q=GrXYaphs');

    // 4. Clearing removes ?q=
    const header = document.querySelector('header')!;
    await user.click(within(header).getByRole('button', { name: 'Clear search' }));
    expect(searchInput.value).toBe('');
    expect(window.location.pathname).toBe('/explore');
    expect(window.location.search).toBe('');

    // 5. Navigating to Dashboard via Sidebar pushes a history entry, and search box is empty there
    const lengthBeforeDash = window.history.length;
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');
    expect(window.history.length).toBe(lengthBeforeDash + 1);
    expect(searchInput.value).toBe('');

    // 6. Typing in Topbar on Dashboard pushes /explore?q=...
    const lengthOnDash = window.history.length;
    await user.type(searchInput, 'Alg');
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/explore');
    expect(window.location.search).toBe('?q=Alg');
    expect(window.history.length).toBe(lengthOnDash + 1);
  });
});
