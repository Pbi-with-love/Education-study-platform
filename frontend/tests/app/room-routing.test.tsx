import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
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
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureSessionSummary,
  fixtureSnapshot,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

describe('app/room-routing', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      writable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(new Error('Permission denied')),
      },
    });
    setAccessToken(null);
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-room', user: fixtureUser },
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
      'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
      'POST /api/rooms/room-1/leave': {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      },
      'GET /api/sessions/session-1/summary': {
        status: 200,
        body: fixtureSessionSummary,
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('opening /rooms/:roomId while not in a room shows join screen with no join POST, no socket emit, no getUserMedia, and no lobby fetch', async () => {
    window.history.pushState(null, '', '/rooms/room-1');
    render(<App />);

    expect(await screen.findByRole('button', { name: /^Join room$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to rooms/i })).toBeInTheDocument();

    expect(stub.calls.filter((c) => c.path.includes('/join'))).toHaveLength(0);
    expect(stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms')).toHaveLength(0);
    expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(0);
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it('clicking Join room on the join screen disables with Joining..., sends one POST and one room:join emit', async () => {
    const user = userEvent.setup();
    let resolveJoin!: (value: { status: number; body: unknown }) => void;
    stub.setRoute(
      'POST',
      '/api/rooms/room-1/join',
      () =>
        new Promise((resolve) => {
          resolveJoin = resolve;
        }),
    );

    window.history.pushState(null, '', '/rooms/room-1');
    render(<App />);

    const joinBtn = await screen.findByRole('button', { name: /^Join room$/i });
    await user.click(joinBtn);

    const joiningBtn = await screen.findByRole('button', { name: /Joining\.\.\./i });
    expect(joiningBtn).toBeDisabled();

    resolveJoin({ status: 200, body: fixtureJoinResponse });
    await act(async () => {
      await Promise.resolve();
    });

    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(
      stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/join'),
    ).toHaveLength(1);
    expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(1);
  });

  it('keeps the join screen on join failure, shows server error with role=alert, and allows retry', async () => {
    const user = userEvent.setup();
    stub.setRoute(
      'POST',
      '/api/rooms/room-1/join',
      { status: 404, body: { ok: false, code: 'ROOM_NOT_FOUND', message: 'Room not found.' } },
      { status: 200, body: fixtureJoinResponse },
    );

    window.history.pushState(null, '', '/rooms/room-1');
    render(<App />);

    const joinBtn = await screen.findByRole('button', { name: /^Join room$/i });
    await user.click(joinBtn);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('We could not find this room.');

    const retryBtn = screen.getByRole('button', { name: /^Join room$/i });
    expect(retryBtn).toBeEnabled();
    await user.click(retryBtn);

    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  });

  it('Back to rooms navigates to /rooms lobby', async () => {
    const user = userEvent.setup();
    window.history.pushState(null, '', '/rooms/room-1');
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /Back to rooms/i }));

    expect(await screen.findByText('Open study rooms')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/rooms');
  });

  it('joins directly from lobby with replace to /rooms/<slug>, survives Dashboard, / and Back, and enforces single room', async () => {
    const user = userEvent.setup();
    window.history.pushState(null, '', '/rooms');
    render(<App />);

    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    const historyLengthBeforeJoin = window.history.length;

    await joinFromLobby(user);
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });

    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint');
    expect(window.history.length).toBe(historyLengthBeforeJoin);

    // Receive a chat message in room
    await act(async () => {
      fakeSocket.trigger('chat:new', {
        id: 'msg-persist',
        roomId: 'room-1',
        sessionId: 'session-1',
        body: 'Persisted across routes!',
        createdAt: '2026-12-20T10:30:00.000Z',
        senderUserId: 'user-2',
        senderName: 'Maya Chen',
        senderAvatarUrl: null,
        messageType: 'text',
      });
    });
    expect(screen.getByText('Persisted across routes!')).toBeInTheDocument();

    // Navigate to Dashboard
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');

    // Navigate to Landing (/)
    await user.click(screen.getAllByRole('button', { name: /Go to Landing/i })[0]);
    expect(await screen.findByText(/THE NEXUS OF/i)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/');

    // Return via browser Back twice (/ -> /dashboard -> /rooms/dsa-graph-sprint)
    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'));
    window.history.back();
    await waitFor(() => expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint'));

    expect(screen.getByText('Persisted across routes!')).toBeInTheDocument();
    expect(
      stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/join'),
    ).toHaveLength(1);
    expect(fakeSocket.emitted.filter((e) => e.event === 'room:leave')).toHaveLength(0);
    expect(fakeSocket.disconnect).not.toHaveBeenCalled();

    // Only one room at a time: navigating to /rooms/room-2 inside app replaces with /rooms/dsa-graph-sprint
    await act(async () => {
      window.history.pushState(null, '', '/rooms/room-2');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    await waitFor(() => {
      expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint');
    });
    expect(
      stub.calls.filter((c) => c.method === 'POST' && c.path === '/api/rooms/room-2/join'),
    ).toHaveLength(0);
  });

  it('after Leave, pressing Back onto the old room URL shows the join screen without auto-joining or calling getUserMedia', async () => {
    const user = userEvent.setup();
    window.history.pushState(null, '', '/rooms/room-1');
    render(<App />);

    // Join via join screen
    await user.click(await screen.findByRole('button', { name: /^Join room$/i }));
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    // Visit Dashboard then return to /rooms/room-1 so history has /rooms/room-1
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: /Study Room/i })[0]);
    await waitFor(() => expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint'));

    // Leave room -> replaces with summary, then Back to rooms -> /rooms
    await user.click(screen.getByRole('button', { name: /^Leave room$/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    await user.click(await screen.findByRole('button', { name: /Back to rooms/i }));
    expect(await screen.findByText('Open study rooms')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/rooms');

    const joinCallsBeforeBack = stub.calls.filter((c) => c.path.includes('/join')).length;
    (navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockClear();

    // Navigate back onto /rooms/room-1 via history
    await act(async () => {
      window.history.pushState(null, '', '/rooms/room-1');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(await screen.findByRole('button', { name: /^Join room$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to rooms/i })).toBeInTheDocument();
    expect(stub.calls.filter((c) => c.path.includes('/join'))).toHaveLength(joinCallsBeforeBack);
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it('room:closed while on Dashboard keeps the user on Dashboard', async () => {
    const user = userEvent.setup();
    window.history.pushState(null, '', '/rooms');
    render(<App />);

    await joinFromLobby(user);
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');

    await act(async () => {
      fakeSocket.trigger('room:closed', {
        roomId: 'room-1',
        closedByUserId: fixtureUser.id,
        message: 'The room host has closed this room.',
      });
    });

    await waitFor(() => {
      expect(window.location.pathname).toBe('/dashboard');
      expect(screen.getByText('Weekly Wrap')).toBeInTheDocument();
    });
  });

  it('encodes roomId from URL so path traversal cannot alter the preview endpoint', async () => {
    stub.setRoute('GET', '/api/rooms/..%2F..%2Fauth%2Flogout/preview', {
      status: 404,
      body: { ok: false, code: 'ROOM_NOT_FOUND', message: 'Room not found.' },
    });

    window.history.pushState(null, '', '/rooms/..%2F..%2Fauth%2Flogout');
    render(<App />);

    expect(await screen.findByText('We could not find this room.')).toBeInTheDocument();
    const previewCall = stub.calls.find((c) => c.path.endsWith('/preview'));
    expect(previewCall?.path).toBe('/api/rooms/..%2F..%2Fauth%2Flogout/preview');
    expect(stub.calls.filter((c) => c.path === '/api/auth/logout')).toHaveLength(0);
    expect(stub.calls.filter((c) => c.path.includes('/join'))).toHaveLength(0);
  });
});
