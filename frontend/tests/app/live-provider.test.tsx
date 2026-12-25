import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import App from '../../src/App';
import { Toaster } from '../../src/components/ui/sonner';
import { LiveProvider, useLiveEvent, useLiveReconnect } from '../../src/features/live';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import { enterThroughPreview } from '../helpers/entry';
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

function makeAppStub(loggedIn = true) {
  return installFetchStub({
    'POST /api/auth/refresh': loggedIn
      ? { status: 200, body: { ok: true, accessToken: 'tok-user-1', user: fixtureUser } }
      : { status: 401, body: { ok: false, code: 'UNAUTHENTICATED', message: 'No session.' } },
    'GET /api/auth/me': loggedIn
      ? { status: 200, body: { ok: true, user: fixtureUser } }
      : { status: 401, body: { ok: false, code: 'UNAUTHENTICATED', message: 'No session.' } },
    'POST /api/auth/login': {
      status: 200,
      body: { ok: true, accessToken: 'tok-login', user: fixtureUser },
    },
    'POST /api/auth/register': {
      status: 201,
      body: { ok: true, accessToken: 'tok-register', user: fixtureUser },
    },
    'POST /api/auth/logout': { status: 200, body: { ok: true, message: 'Logged out.' } },
    'DELETE /api/users/me': { status: 200, body: { ok: true } },
    'GET /api/rooms': { status: 200, body: fixtureLobby },
    'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
    'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
    'GET /api/topics': { status: 200, body: { ok: true, topics: [] } },
    'GET /api/users/onboarding': {
      status: 200,
      body: { ok: true, onboarding: { done: true, topics: [], level: null, goal: null, timeZone: null } },
    },
    'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
    'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
    'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
    'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
    'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
    'GET /api/users/feed': { status: 200, body: fixtureUserFeed },
    'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
    'POST /api/rooms/room-1/leave': { status: 200, body: { ok: true, message: 'Left.' } },
    'GET /api/sessions/session-1/summary': { status: 200, body: fixtureSessionSummary },
  });
}

describe('LiveProvider (<App />)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    pool.reset();
    toast.dismiss();
    setAccessToken(null);
    window.localStorage.clear();
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub?.restore();
  });

  it('opens no socket while logged out, and opens after login', async () => {
    const user = userEvent.setup();
    stub = makeAppStub(false);
    window.history.pushState(null, '', '/login');

    render(<App />);
    expect(await screen.findByRole('button', { name: /Sign in/i })).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(0);

    await user.type(screen.getByPlaceholderText('you@example.com'), fixtureUser.email);
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(1);
    expect(pool.live.auth).toEqual({ token: 'tok-login' });
    expect(pool.live.emitted).toHaveLength(0);
  });

  it('opens after register', async () => {
    const user = userEvent.setup();
    stub = makeAppStub(false);
    window.history.pushState(null, '', '/register');

    render(<App />);
    expect(await screen.findByRole('button', { name: /Create account/i })).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(0);

    await user.type(screen.getByPlaceholderText('you@example.com'), fixtureUser.email);
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Create account/i }));

    await waitFor(() => expect(pool.openSockets()).toHaveLength(1));
    expect(pool.live.auth).toEqual({ token: 'tok-register' });
    expect(pool.live.emitted).toHaveLength(0);
  });

  it('opens after a restored session and closes at logout, then opens fresh for a new user', async () => {
    const user = userEvent.setup();
    stub = makeAppStub(true);
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'tok-user-2', user: fixtureOtherUser },
    });
    window.history.pushState(null, '', '/explore');

    render(<App />);
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(1);
    const firstLive = pool.live;
    expect(firstLive.auth).toEqual({ token: 'tok-user-1' });

    // Logout closes the live socket
    await user.click(screen.getByRole('button', { name: /Logout|Sign out/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(pool.openSockets()).toHaveLength(0);
    expect(firstLive.connected).toBe(false);

    // Log in as a different user -> new socket with new token
    await user.click(screen.getByRole('button', { name: /^Login$/i }));
    await user.type(screen.getByPlaceholderText('you@example.com'), fixtureOtherUser.email);
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(1);
    expect(pool.live).not.toBe(firstLive);
    expect(pool.live.auth).toEqual({ token: 'tok-user-2' });
  });

  it('closes at account deletion', async () => {
    const user = userEvent.setup();
    stub = makeAppStub(true);
    window.history.pushState(null, '', '/settings');

    render(<App />);
    expect(await screen.findByRole('button', { name: /Delete account/i })).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(1);
    const liveSock = pool.live;

    await user.click(screen.getByRole('button', { name: /Delete account/i }));
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(pool.openSockets()).toHaveLength(0);
    expect(liveSock.connected).toBe(false);
  });

  it('keeps two sockets during a stay, one before and after; room drop leaves live alone; live drop shows nothing', async () => {
    const user = userEvent.setup();
    stub = makeAppStub(true);
    window.history.pushState(null, '', '/rooms/dsa-graph-sprint');

    render(<App />);
    await screen.findByRole('button', { name: /^Join room$/i });

    // Before entering room: 1 open socket (live)
    expect(pool.openSockets()).toHaveLength(1);
    const liveSock = pool.live;

    // Enter room -> 2 open sockets (live + room)
    await enterThroughPreview(user);
    await waitFor(() => expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true));
    await act(async () => {
      pool.room.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(2);
    expect(pool.live).toBe(liveSock);
    expect(liveSock.emitted).toHaveLength(0);

    // Room drop leaves live socket alone
    const roomSock = pool.room;
    roomSock.connectMode = 'manual';
    await act(async () => {
      roomSock.connected = false;
      roomSock.trigger('disconnect', 'transport close');
    });
    expect(await screen.findByText('Connection lost. Reconnecting...')).toBeInTheDocument();
    expect(liveSock.connected).toBe(true);

    // Restore room socket
    await act(async () => {
      roomSock.connected = true;
      roomSock.trigger('connect');
    });
    await waitFor(() => expect(roomSock.pendingAcks.some((p) => p.event === 'room:join')).toBe(true));
    await act(async () => {
      roomSock.answerJoin(fixtureSnapshot);
    });
    await waitFor(() => {
      expect(screen.queryByText('Connection lost. Reconnecting...')).not.toBeInTheDocument();
    });

    // Live drop shows nothing (no strip, no toast) and leaves room socket alone
    liveSock.connectMode = 'manual';
    await act(async () => {
      liveSock.connected = false;
      liveSock.trigger('disconnect', 'transport close');
    });
    expect(screen.queryByText(/Connection lost/i)).not.toBeInTheDocument();
    expect(document.querySelector('[data-sonner-toast]')).not.toBeInTheDocument();
    expect(roomSock.connected).toBe(true);

    // Reconnect live socket
    await act(async () => {
      liveSock.connected = true;
      liveSock.trigger('connect');
    });

    // Leave room -> back to 1 open socket (live)
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    expect(pool.openSockets()).toHaveLength(1);
    expect(pool.openSockets()[0]).toBe(liveSock);
  });

  it('useLiveEvent keeps latest handler without rebinding and useLiveReconnect fires on reconnect only', () => {
    setAccessToken('tok-hook');
    const seen: string[] = [];
    const reconnects = vi.fn();

    function Listener({ label }: { label: string }) {
      useLiveEvent('achievement:unlocked', (payload) => {
        seen.push(`${label}:${payload.code}`);
      });
      useLiveReconnect(reconnects);
      return null;
    }

    const { rerender, unmount } = render(
      <LiveProvider currentUser={fixtureUser} held={false}>
        <Listener label="v1" />
      </LiveProvider>,
    );

    const liveSock = pool.live;
    const onCountBefore = liveSock.on.mock.calls.filter(
      (c) => c[0] === 'achievement:unlocked',
    ).length;

    // Re-render with a new inline handler -> must NOT rebind on socket
    rerender(
      <LiveProvider currentUser={fixtureUser} held={false}>
        <Listener label="v2" />
      </LiveProvider>,
    );
    const onCountAfter = liveSock.on.mock.calls.filter(
      (c) => c[0] === 'achievement:unlocked',
    ).length;
    expect(onCountAfter).toBe(onCountBefore);

    // Event calls the latest handler (v2)
    act(() => {
      liveSock.trigger('achievement:unlocked', {
        code: 'TEST_CODE',
        name: 'Test',
        description: 'Desc',
        rarity: 'common',
      });
    });
    expect(seen).toEqual(['v2:TEST_CODE']);

    // First connect did not fire reconnect; drop + reconnect does
    expect(reconnects).not.toHaveBeenCalled();
    act(() => {
      liveSock.connected = false;
      liveSock.trigger('disconnect', 'transport close');
      window.dispatchEvent(new Event('online'));
    });
    expect(reconnects).toHaveBeenCalledTimes(1);

    // Unmount removes listeners
    unmount();
    expect(liveSock.totalListenerCount()).toBe(0);
  });

  it('direct change of user without logout closes old socket, drops old held notices, and delivers nothing of the old user', async () => {
    setAccessToken('tok-user-a');
    const seen: string[] = [];

    function Listener() {
      useLiveEvent('achievement:unlocked', (payload) => {
        seen.push(payload.code);
      });
      return null;
    }

    const { rerender, unmount } = render(
      <>
        <LiveProvider currentUser={fixtureUser} held={true}>
          <Listener />
        </LiveProvider>
        <Toaster />
      </>,
    );

    const oldSock = pool.live;
    expect(oldSock.connected).toBe(true);

    // Hold a notice for user A while in focus
    act(() => {
      oldSock.trigger('achievement:unlocked', {
        code: 'USER_A_HELD',
        name: 'User A Held',
        description: 'Held for user A.',
        rarity: 'common',
      });
    });
    expect(seen).toEqual(['USER_A_HELD']);
    expect(screen.queryByText('User A Held')).not.toBeInTheDocument();

    // Direct switch to user B without logging out first
    setAccessToken('tok-user-b');
    rerender(
      <>
        <LiveProvider currentUser={fixtureOtherUser} held={false}>
          <Listener />
        </LiveProvider>
        <Toaster />
      </>,
    );

    expect(oldSock.connected).toBe(false);
    expect(oldSock.totalListenerCount()).toBe(0);
    expect(pool.openSockets()).toHaveLength(1);
    const newSock = pool.live;
    expect(newSock).not.toBe(oldSock);
    expect(newSock.auth).toEqual({ token: 'tok-user-b' });

    // Old user's held notice must not show, and late events on oldSock must not arrive
    expect(screen.queryByText('User A Held')).not.toBeInTheDocument();
    act(() => {
      oldSock.trigger('achievement:unlocked', {
        code: 'LATE_OLD_USER',
        name: 'Late Old User',
        description: 'Should be ignored.',
        rarity: 'common',
      });
    });
    expect(seen).toEqual(['USER_A_HELD']);
    expect(screen.queryByText('Late Old User')).not.toBeInTheDocument();

    // New user receives events on newSock, including the same achievement code
    act(() => {
      newSock.trigger('achievement:unlocked', {
        code: 'USER_A_HELD',
        name: 'User B Award',
        description: 'For user B.',
        rarity: 'common',
      });
    });
    expect(seen).toEqual(['USER_A_HELD', 'USER_A_HELD']);
    expect(await screen.findByText('User B Award')).toBeInTheDocument();

    unmount();
  });

  it('leaves the live connection open after a kick or room:closed', async () => {
    const user = userEvent.setup();
    stub = makeAppStub(true);
    window.history.pushState(null, '', '/rooms/dsa-graph-sprint');

    render(<App />);
    await screen.findByRole('button', { name: /^Join room$/i });
    const liveSock = pool.live;

    // Enter room -> 2 open sockets
    await enterThroughPreview(user);
    await waitFor(() => expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true));
    await act(async () => {
      pool.room.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(2);

    // Kicked from room -> room socket closes, live socket stays open
    await act(async () => {
      pool.room.trigger('member:removed', {
        roomId: 'room-1',
        userId: fixtureUser.id,
        reason: 'kicked',
      });
    });
    await waitFor(() => expect(pool.room.connected).toBe(false));
    expect(pool.openSockets()).toEqual([liveSock]);
    expect(liveSock.connected).toBe(true);

    // Live connection still delivers achievements after kick
    await act(async () => {
      liveSock.trigger('achievement:unlocked', {
        code: 'AFTER_KICK',
        name: 'After Kick',
        description: 'Still live.',
        rarity: 'common',
      });
    });
    expect(await screen.findByText('After Kick')).toBeInTheDocument();

    // Re-enter room, then host closes room -> live socket still stays open
    await user.click(screen.getAllByRole('button', { name: /Study Room/i })[0]);
    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));
    await user.click(await screen.findByRole('button', { name: /^Join room$/i }));
    await enterThroughPreview(user);
    await waitFor(() => expect(pool.room.pendingAcks.some((p) => p.event === 'room:join')).toBe(true));
    await act(async () => {
      pool.room.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(2);

    await act(async () => {
      pool.room.trigger('room:closed', {
        roomId: 'room-1',
        closedByUserId: fixtureOtherUser.id,
        message: 'The room host has closed this room.',
      });
    });
    await waitFor(() => expect(pool.room.connected).toBe(false));
    expect(pool.openSockets()).toEqual([liveSock]);
    expect(liveSock.connected).toBe(true);
  });
});
