import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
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
  fixtureSessionStudiedFeedItem,
  fixtureSessionSummary,
  fixtureSkillTree,
  fixtureSnapshot,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

describe('Spec 027: Session Summary (<App />)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    setAccessToken(null);
    window.history.pushState(null, '', '/rooms');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-sum', user: fixtureUser },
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
      'GET /api/sessions/session-1/summary': { status: 200, body: fixtureSessionSummary },
    });
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
  });

  async function enterRoom(user: ReturnType<typeof userEvent.setup>, lurk = false) {
    render(<App />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    if (lurk) {
      await user.click(screen.getByRole('checkbox', { name: /watch silently|lurk/i }));
    }
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({ ...fixtureSnapshot, isLurker: lurk });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  it('Leave opens summary at once while POST /leave is pending, fetches summary once after leave settles (also if leave fails)', async () => {
    const user = userEvent.setup();
    let resolveLeave!: (v: { status: number; body: unknown }) => void;
    stub.setRoute(
      'POST',
      '/api/rooms/room-1/leave',
      () =>
        new Promise((resolve) => {
          resolveLeave = resolve;
        }),
    );

    await enterRoom(user);
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));

    // Opens immediately while leave is still in flight; buttons are already visible
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    expect(screen.getByRole('button', { name: /Back to rooms/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Go to profile/i })).toBeInTheDocument();

    // Summary has NOT been fetched yet
    expect(
      stub.calls.filter((c) => c.path === '/api/sessions/session-1/summary'),
    ).toHaveLength(0);

    // Even if POST /leave fails (500), summary is fetched once after it settles
    resolveLeave({ status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } });

    expect(await screen.findByText('Finish Dijkstra notes')).toBeInTheDocument();
    expect(
      stub.calls.filter((c) => c.path === '/api/sessions/session-1/summary'),
    ).toHaveLength(1);
  });

  it('Back to rooms during pending leave fetches lobby once after leave finishes', async () => {
    const user = userEvent.setup();
    let resolveLeave!: (v: { status: number; body: unknown }) => void;
    stub.setRoute(
      'POST',
      '/api/rooms/room-1/leave',
      () =>
        new Promise((resolve) => {
          resolveLeave = resolve;
        }),
    );

    await enterRoom(user);
    const lobbyCallsBefore = stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms').length;

    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));

    await user.click(screen.getByRole('button', { name: /Back to rooms/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));

    // Lobby not fetched until leave settles
    expect(
      stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms').length,
    ).toBe(lobbyCallsBefore);

    resolveLeave({ status: 200, body: { ok: true, message: 'Left room successfully.' } });
    await waitFor(() => {
      expect(
        stub.calls.filter((c) => c.method === 'GET' && c.path === '/api/rooms').length,
      ).toBe(lobbyCallsBefore + 1);
    });
  });

  it('renders running notice, empty states, and participant list in received order', async () => {
    stub.setRoute('GET', '/api/sessions/session-1/summary', {
      status: 200,
      body: {
        ok: true,
        summary: {
          ...fixtureSessionSummary.summary,
          endedAt: null,
          me: { studyMinutes: 12, focusMinutes: 0, goals: [] },
          questions: { total: 0, answered: 0 },
          room: { id: 'room-1', title: 'DSA - Graph Sprint', goalsDone: 0, goalsTotal: 0 },
          participants: [
            {
              userId: 'user-2',
              username: 'mayachen',
              displayName: 'Maya Chen',
              avatarUrl: '',
              focusMinutes: 0,
            },
            {
              userId: 'user-1',
              username: 'alexrivera',
              displayName: 'Alex Rivera',
              avatarUrl: '',
              focusMinutes: 0,
            },
          ],
        },
      },
    });

    window.history.pushState(null, '', '/sessions/session-1/summary');
    render(<App />);

    expect(
      await screen.findByText('This session is still running, so these numbers can change.'),
    ).toBeInTheDocument();
    expect(screen.getByText('No focus timer ran while you were here.')).toBeInTheDocument();
    expect(screen.getByText('You set no goals in this session.')).toBeInTheDocument();
    expect(screen.getByText('No questions were asked.')).toBeInTheDocument();

    // Order received: Maya Chen before Alex Rivera (scoped to main content, excluding Topbar)
    const html = screen.getByRole('main').innerHTML;
    expect(html.indexOf('Maya Chen')).toBeLessThan(html.indexOf('Alex Rivera'));
  });

  it('handles SESSION_NOT_FOUND, BANNED, and generic error with Try again', async () => {
    const user = userEvent.setup();
    stub.setRoute(
      'GET',
      '/api/sessions/session-404/summary',
      { status: 404, body: { ok: false, code: 'SESSION_NOT_FOUND', message: 'Session not found.' } },
    );
    window.history.pushState(null, '', '/sessions/session-404/summary');
    const { unmount } = render(<App />);

    expect(
      await screen.findByText(
        'There is no summary for this session. You get one after spending a little time in a room.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to rooms/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Go to profile/i })).toBeInTheDocument();
    unmount();

    stub.setRoute(
      'GET',
      '/api/sessions/session-403/summary',
      { status: 403, body: { ok: false, code: 'BANNED', message: 'You are banned.' } },
    );
    window.history.pushState(null, '', '/sessions/session-403/summary');
    const r2 = render(<App />);
    expect(await screen.findByText('You can no longer see this session.')).toBeInTheDocument();
    r2.unmount();

    stub.setRoute(
      'GET',
      '/api/sessions/session-500/summary',
      { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Temporary outage.' } },
      { status: 200, body: fixtureSessionSummary },
    );
    window.history.pushState(null, '', '/sessions/session-500/summary');
    render(<App />);
    expect(await screen.findByText('Temporary outage.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Try again/i }));
    expect(await screen.findByText('Finish Dijkstra notes')).toBeInTheDocument();
  });

  it('host closing room opens summary with host message on top and no toast; viewer goes to lobby', async () => {
    const user = userEvent.setup();
    await enterRoom(user, false);

    await act(async () => {
      fakeSocket.trigger('room:closed', {
        roomId: 'room-1',
        closedByUserId: fixtureUser.id,
        message: 'The room host has closed this room.',
      });
    });

    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    expect(await screen.findByText('The room host has closed this room.')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0);

    // Go back to lobby and enter as viewer -> Leave goes to lobby, not summary
    await user.click(screen.getByRole('button', { name: /Back to rooms/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));

    await user.click(screen.getByRole('checkbox', { name: /watch silently|lurk/i }));
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await act(async () => {
      fakeSocket.answerJoin({ ...fixtureSnapshot, isLurker: true });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));
  });

  it('Profile activity feed renders View summary only on session_studied with entity_id and opens summary', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/feed', {
      status: 200,
      body: {
        ok: true,
        feed: [fixtureSessionStudiedFeedItem, ...fixtureUserFeed.feed],
      },
    });

    window.history.pushState(null, '', '/profile');
    render(<App />);

    const viewBtn = await screen.findByRole('button', {
      name: /View summary.*Studied 42 min in DSA - Graph Sprint/i,
    });
    expect(screen.getAllByRole('button', { name: /View summary/i })).toHaveLength(1);

    await user.click(viewBtn);
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    expect(await screen.findByText('Finish Dijkstra notes')).toBeInTheDocument();
  });
});
