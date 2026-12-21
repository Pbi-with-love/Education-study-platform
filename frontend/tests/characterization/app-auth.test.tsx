import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import App from '../../src/App';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureKnowledgeFeed,
  fixtureLobby,
  fixtureTrendingTopics,
  fixtureUser,
} from '../helpers/fixtures';

describe('App auth flow characterization', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken(null);
    stub = installFetchStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('shows restoring message during bootstrap and lands on Landing when refresh fails', async () => {
    let resolveRefresh!: (res: { status: number; body: unknown }) => void;
    const pendingRefresh = new Promise<{ status: number; body: unknown }>((resolve) => {
      resolveRefresh = resolve;
    });
    stub.setRoute('POST', '/api/auth/refresh', () => pendingRefresh);

    render(<App />);
    expect(screen.getByText('Restoring your session...')).toBeInTheDocument();

    resolveRefresh({ status: 401, body: { ok: false, message: 'Refresh token is required.' } });

    await waitFor(() => {
      expect(screen.getByText(/THE NEXUS OF/i)).toBeInTheDocument();
    });
  });

  it('shows server error on failed login, reaches Explore on success, and returns to Landing on logout', async () => {
    const user = userEvent.setup();

    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, message: 'No session' },
    });
    stub.setRoute(
      'POST',
      '/api/auth/login',
      { status: 401, body: { ok: false, message: 'Invalid credentials.' } },
      { status: 200, body: { ok: true, accessToken: 'tok-ok', user: fixtureUser } },
    );
    stub.setRoute('GET', '/api/rooms', { status: 200, body: fixtureLobby });
    stub.setRoute('GET', '/api/topics/trending', { status: 200, body: fixtureTrendingTopics });
    stub.setRoute('GET', '/api/rooms/knowledge-feed', { status: 200, body: fixtureKnowledgeFeed });
    stub.setRoute('GET', '/api/users/last-session', { status: 200, body: { ok: true, room: null } });
    stub.setRoute('POST', '/api/auth/logout', {
      status: 200,
      body: { ok: true, message: 'Logged out successfully.' },
    });

    render(<App />);

    // Wait for Landing and click Login
    const loginBtn = await screen.findByRole('button', { name: /^Login$/i });
    await user.click(loginBtn);

    // Fill invalid credentials
    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'wrongpass');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));

    // Server error message shown
    expect(await screen.findByText('Invalid credentials.')).toBeInTheDocument();

    // Retry submit -> succeeds and navigates to Explore
    await user.click(screen.getByRole('button', { name: /Sign in/i }));
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();

    // Logout via Topbar button returns to Landing
    await user.click(screen.getByTitle('Logout'));
    expect(await screen.findByText(/THE NEXUS OF/i)).toBeInTheDocument();
  });
});
