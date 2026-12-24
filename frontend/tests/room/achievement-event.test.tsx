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
  fixtureOtherUser,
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

const FIRST_ROOM_AWARD = {
  code: 'FIRST_ROOM',
  name: 'First Room',
  description: 'Joined your first study room.',
  rarity: 'common' as const,
};

const FOCUS_MASTER_AWARD = {
  code: 'FOCUS_MASTER',
  name: 'Focus Master',
  description: 'Completed a focus session.',
  rarity: 'rare' as const,
};

describe('achievement:unlocked socket event (<App />)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    setAccessToken(null);
    window.history.pushState(null, '', '/rooms');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-user-1', user: fixtureUser },
      },
      'POST /api/auth/logout': { status: 200, body: { ok: true, message: 'Logged out.' } },
      'POST /api/auth/login': {
        status: 200,
        body: { ok: true, accessToken: 'tok-user-2', user: fixtureOtherUser },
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
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
  });

  async function startJoin(user: ReturnType<typeof userEvent.setup>, answerSnapshot = true) {
    render(<App />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    if (answerSnapshot) {
      await act(async () => {
        fakeSocket.answerJoin(fixtureSnapshot);
      });
      expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    }
  }

  it('shows the toast in the room, on Dashboard, and before the snapshot', async () => {
    const user = userEvent.setup();
    await startJoin(user, false);

    // 1. Before snapshot (still joining)
    await act(async () => {
      fakeSocket.trigger('achievement:unlocked', FIRST_ROOM_AWARD);
    });
    expect(await screen.findByText('First Room')).toBeInTheDocument();

    // Now finish snapshot -> in the room
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    // 2. In the room (second code)
    await act(async () => {
      fakeSocket.trigger('achievement:unlocked', FOCUS_MASTER_AWARD);
    });
    expect(await screen.findByText('Focus Master')).toBeInTheDocument();

    // 3. On Dashboard (third code)
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();

    await act(async () => {
      fakeSocket.trigger('achievement:unlocked', {
        code: 'STREAK_7',
        name: 'Seven Day Streak',
        description: 'Studied 7 days in a row.',
        rarity: 'epic',
      });
    });
    expect(await screen.findByText('Seven Day Streak')).toBeInTheDocument();
  });

  it('ignores the same code twice, also after leaving and joining again, while two different codes both show', async () => {
    const user = userEvent.setup();
    await startJoin(user, true);

    await act(async () => {
      fakeSocket.trigger('achievement:unlocked', FIRST_ROOM_AWARD);
      fakeSocket.trigger('achievement:unlocked', FIRST_ROOM_AWARD);
    });
    expect(await screen.findAllByText('First Room')).toHaveLength(1);

    await act(async () => {
      fakeSocket.trigger('achievement:unlocked', FOCUS_MASTER_AWARD);
    });
    expect(await screen.findByText('Focus Master')).toBeInTheDocument();
    expect(screen.getAllByText('First Room')).toHaveLength(1);

    // Dismiss existing toasts, leave room, join again, send same FIRST_ROOM code -> still ignored
    toast.dismiss();
    await waitFor(() => {
      expect(screen.queryByText('First Room')).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    await user.click(await screen.findByRole('button', { name: /Back to rooms/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));
    expect(await screen.findByText('Create a new room')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await act(async () => {
      fakeSocket.trigger('achievement:unlocked', FIRST_ROOM_AWARD);
    });
    expect(screen.queryByText('First Room')).not.toBeInTheDocument();
  });

  it('allows the next user on the same tab to see the same achievement code', async () => {
    const user = userEvent.setup();
    await startJoin(user, true);

    await act(async () => {
      fakeSocket.trigger('achievement:unlocked', FIRST_ROOM_AWARD);
    });
    expect(await screen.findByText('First Room')).toBeInTheDocument();

    // Log out user 1
    toast.dismiss();
    await user.click(screen.getByRole('button', { name: /Logout|Sign out/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));

    // Log in user 2 on the same tab
    await user.click(screen.getByRole('button', { name: /^Login$/i }));
    await user.type(screen.getByPlaceholderText('you@example.com'), fixtureOtherUser.email);
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: /Study Room/i })[0]);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });

    await act(async () => {
      fakeSocket.trigger('achievement:unlocked', FIRST_ROOM_AWARD);
    });
    expect(await screen.findByText('First Room')).toBeInTheDocument();
  });

  it('ignores unlockedAchievement in the HTTP join response', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/rooms/room-1/join', {
      status: 200,
      body: {
        ...fixtureJoinResponse,
        unlockedAchievement: FIRST_ROOM_AWARD,
      },
    });

    await startJoin(user, true);
    expect(screen.queryByText('Achievement unlocked')).not.toBeInTheDocument();
    expect(screen.queryByText('First Room')).not.toBeInTheDocument();
  });
});
