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
import { joinFromLobby } from '../helpers/entry';

describe('Pending chat messages, Leave without quiz, and WebRTC first offer (Spec 022b)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    setAccessToken(null);
    window.history.pushState(null, '', '/rooms');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-init', user: fixtureUser },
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
    vi.useRealTimers();
    setAccessToken(null);
    stub.restore();
  });

  async function enterRoom(user: ReturnType<typeof userEvent.setup>) {
    render(<App />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user);
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  it('shows "Sending..." at once, clears input, and turns into a normal message once', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const input = screen.getByPlaceholderText('Send a message...');
    await user.type(input, 'Optimistic hello');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    // Appears at once marked "Sending..." and input is cleared
    expect(input).toHaveValue('');
    expect(screen.getByText('Optimistic hello')).toBeInTheDocument();
    expect(screen.getByText('Sending...')).toBeInTheDocument();

    const sentCid = (
      fakeSocket.emitted.find((e) => e.event === 'chat:send')?.args[0] as { clientMessageId?: string }
    )?.clientMessageId ?? null;

    const serverMsg = {
      id: 'srv-msg-1',
      questionId: null,
      roomId: 'room-1',
      sessionId: 'session-1',
      body: 'Optimistic hello',
      createdAt: '2026-12-20T10:21:00.000Z',
      senderUserId: fixtureUser.id,
      senderName: fixtureUser.displayName,
      senderAvatarUrl: fixtureUser.avatarUrl,
      messageType: 'text' as const,
      clientMessageId: sentCid,
    };

    await act(async () => {
      fakeSocket.answerLastAck('chat:send', { ok: true, data: serverMsg });
      fakeSocket.trigger('chat:new', serverMsg);
    });

    expect(screen.queryByText('Sending...')).not.toBeInTheDocument();
    expect(screen.getAllByText('Optimistic hello')).toHaveLength(1);
  });

  it('CHAT_LOCKED marks message "Not sent" with reason, announces politely, shows no toast, and allows independent states', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const input = screen.getByPlaceholderText('Send a message...');
    await user.type(input, 'First msg');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await user.type(input, 'Second msg');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(screen.getAllByText('Sending...')).toHaveLength(2);

    // Refuse only the first message
    await act(async () => {
      fakeSocket.answerAck('chat:send', {
        ok: false,
        code: 'CHAT_LOCKED',
        message: 'Chat is locked during PROBLEM phase.',
      });
    });

    expect(screen.getByText('Not sent')).toBeInTheDocument();
    expect(
      screen.getByText(/Chat is closed in the Problem phase\. It opens in the next phase or in a break\./i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Retry$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Delete$/i })).toBeInTheDocument();
    // Second message is still Sending...
    expect(screen.getAllByText('Sending...')).toHaveLength(1);

    // Polite live region announces only the failure text, not own message or Sending...
    const chatAside = screen.getByText('Live Chat').closest('aside')!;
    const politeRegion = chatAside.querySelector('[aria-live="polite"]');
    expect(politeRegion).not.toBeNull();
    expect(politeRegion?.textContent).toContain('Not sent');
    expect(politeRegion?.textContent).toContain(
      'Chat is closed in the Problem phase. It opens in the next phase or in a break.',
    );
    expect(politeRegion?.textContent).not.toContain('First msg');
    expect(politeRegion?.textContent).not.toContain('Second msg');
    expect(politeRegion?.textContent).not.toContain('Sending...');

    // No toast shown for failed chat message
    expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(0);
  });

  it('Retry sends the same body and clientMessageId once on a double click and keeps its place', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const input = screen.getByPlaceholderText('Send a message...');
    await user.type(input, 'Retry me');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    await act(async () => {
      fakeSocket.answerLastAck('chat:send', {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Too many messages.',
      });
    });

    expect(screen.getByText('Not sent')).toBeInTheDocument();
    const sendsBefore = fakeSocket.emitted.filter((e) => e.event === 'chat:send');
    const originalCid = (sendsBefore[sendsBefore.length - 1].args[0] as { clientMessageId?: string }).clientMessageId;

    const retryBtn = screen.getByRole('button', { name: /^Retry$/i });
    await user.dblClick(retryBtn);

    const sendsAfter = fakeSocket.emitted.filter((e) => e.event === 'chat:send');
    expect(sendsAfter).toHaveLength(sendsBefore.length + 1);
    expect(sendsAfter[sendsAfter.length - 1].args[0]).toMatchObject({
      body: 'Retry me',
      clientMessageId: originalCid,
    });
    expect(screen.getByText('Sending...')).toBeInTheDocument();
    expect(screen.queryByText('Not sent')).not.toBeInTheDocument();
  });

  it('Delete removes a failed message', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const input = screen.getByPlaceholderText('Send a message...');
    await user.type(input, 'Remove me');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    await act(async () => {
      fakeSocket.answerLastAck('chat:send', {
        ok: false,
        code: 'INTERNAL',
        message: 'Server error.',
      });
    });

    await user.click(screen.getByRole('button', { name: /^Delete$/i }));
    expect(screen.queryByText('Remove me')).not.toBeInTheDocument();
    expect(screen.queryByText('Not sent')).not.toBeInTheDocument();
  });

  it('while offline, Send keeps draft in input, shows offline toast, and disables Retry', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const input = screen.getByPlaceholderText('Send a message...');
    await user.type(input, 'Failed earlier');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await act(async () => {
      fakeSocket.answerLastAck('chat:send', {
        ok: false,
        code: 'INTERNAL',
        message: 'Could not send.',
      });
    });

    // Drop connection -> not live
    fakeSocket.connectMode = 'manual';
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    expect(screen.getByRole('button', { name: /^Retry$/i })).toBeDisabled();

    await user.type(input, 'Offline draft');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(input).toHaveValue('Offline draft');
    expect(
      await screen.findByText('You are offline. Try again when you are back in the room.'),
    ).toBeInTheDocument();
  });

  it('pending and failed states survive a visit to Dashboard, and end of stay clears them', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const input = screen.getByPlaceholderText('Send a message...');
    await user.type(input, 'Pending across nav');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await user.type(input, 'Failed across nav');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    await act(async () => {
      fakeSocket.answerLastAck('chat:send', {
        ok: false,
        code: 'INTERNAL',
        message: 'Failed once.',
      });
    });

    // Visit Dashboard
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();

    // Return to Study Room
    await user.click(screen.getAllByRole('button', { name: /Study Room/i })[0]);
    expect(screen.getByText('Pending across nav')).toBeInTheDocument();
    expect(screen.getByText('Sending...')).toBeInTheDocument();
    expect(screen.getByText('Failed across nav')).toBeInTheDocument();
    expect(screen.getByText('Not sent')).toBeInTheDocument();

    // Leave ends stay and clears outbox -> opens summary -> Back to rooms
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    await user.click(await screen.findByRole('button', { name: /Back to rooms/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/rooms'));
    expect(await screen.findByText('Create a new room')).toBeInTheDocument();

    // Rejoin -> outbox is empty
    await joinFromLobby(user);
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    expect(screen.queryByText('Pending across nav')).not.toBeInTheDocument();
    expect(screen.queryByText('Failed across nav')).not.toBeInTheDocument();
  });

  it('Leave opens the summary with no dialog, emitting room:leave and POST /leave', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    await user.click(screen.getByRole('button', { name: /^Leave$/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(window.location.pathname).toBe('/sessions/session-1/summary'));
    expect(await screen.findByRole('button', { name: /Back to rooms/i })).toBeInTheDocument();
    expect(fakeSocket.emitted.some((e) => e.event === 'room:leave')).toBe(true);
    expect(
      stub.calls.some((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/leave'),
    ).toBe(true);
  });

  it('sends the first webrtc:offer once even when room:join snapshot resolves synchronously before React sets activeSocket', async () => {
    const user = userEvent.setup();
    // Simulate server answering room:join synchronously inside conn.start() before setActiveSocket commits
    const origEmit = fakeSocket.emit.getMockImplementation();
    fakeSocket.emit.mockImplementation((event: string, ...args: unknown[]) => {
      const res = origEmit ? origEmit(event, ...args) : fakeSocket;
      if (event === 'room:join') {
        const last = args[args.length - 1];
        if (typeof last === 'function') {
          (last as (r: unknown) => void)({ ok: true, data: fixtureSnapshot });
        }
      }
      return res;
    });

    render(<App />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user);
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    await waitFor(() => {
      const offers = fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer');
      expect(offers).toHaveLength(1);
      expect((offers[0].args[0] as { targetSocketId: string }).targetSocketId).toBe('sock-maya');
    });

    // No duplicate second offer after settling
    await act(async () => {
      await Promise.resolve();
    });
    expect(fakeSocket.emitted.filter((e) => e.event === 'webrtc:offer')).toHaveLength(1);
  });

  it('mounts a polite live region in ChatPanel before any failure occurs and reads only failure text', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const chatAside = screen.getByText('Live Chat').closest('aside')!;

    // While sending, the polite live region is mounted before failure and stays silent
    const input = screen.getByPlaceholderText('Send a message...');
    await user.type(input, 'Will fail');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(screen.getByText('Sending...')).toBeInTheDocument();

    const liveRegionBefore = chatAside.querySelector('[aria-live="polite"]');
    expect(liveRegionBefore).not.toBeNull();
    expect(liveRegionBefore?.textContent?.trim()).toBe('');

    // Trigger a failure and confirm only the failure text renders inside the same live region
    await act(async () => {
      fakeSocket.answerLastAck('chat:send', {
        ok: false,
        code: 'CHAT_LOCKED',
        message: 'Chat is locked during PROBLEM phase.',
      });
    });

    expect(liveRegionBefore?.contains(screen.getByText('Not sent'))).toBe(true);
    expect(liveRegionBefore?.textContent).toContain(
      'Chat is closed in the Problem phase. It opens in the next phase or in a break.',
    );
    expect(liveRegionBefore?.textContent).not.toContain('Will fail');
    expect(liveRegionBefore?.textContent).not.toContain('Sending...');
  });

  it('blocks a second Retry that arrives before the screen has updated', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    await user.type(screen.getByPlaceholderText('Send a message...'), 'Twice');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    await act(async () => {
      fakeSocket.answerLastAck('chat:send', { ok: false, code: 'INTERNAL', message: 'Nope.' });
    });
    const sends = () => fakeSocket.emitted.filter((e) => e.event === 'chat:send');
    const before = sends().length;

    const retry = screen.getByRole('button', { name: /^Retry$/i });
    act(() => {
      retry.click();
      retry.click();
    });

    expect(sends()).toHaveLength(before + 1);
  });
});
