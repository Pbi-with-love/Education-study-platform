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
  fixtureHistoryRoom,
  fixtureJoinResponse,
  fixtureKnowledgeFeed,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherLiveParticipant,
  fixturePublicRoom,
  fixtureSelfLiveParticipant,
  fixtureSkillTree,
  fixtureSnapshot,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';
import { joinFromLobby, PREVIEW_MARKER } from '../helpers/entry';

describe('features/room RoomProvider integration (<App />)', () => {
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
      'POST /api/rooms/room-2/join': {
        status: 200,
        body: { ...fixtureJoinResponse, room: fixtureHistoryRoom, sessionId: 'session-2' },
      },
      'POST /api/rooms/room-2/leave': {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      },
    });
  });

  afterEach(() => {
    toast.dismiss();
    vi.useRealTimers();
    setAccessToken(null);
    stub.restore();
  });

  async function enterRoomViaLobby(user: ReturnType<typeof userEvent.setup>) {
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

  it('room survives navigating to Dashboard while reconnecting, and status strip appears and empties', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    const statusRegion = screen.getByRole('status');
    expect(statusRegion).toHaveTextContent('You are in the room.');
    expect(statusRegion).not.toHaveTextContent('Connection lost');

    // Drop connection -> strip appears
    fakeSocket.connectMode = 'manual';
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    expect(await screen.findByText('Connection lost. Reconnecting...')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Connection lost. Reconnecting...');

    // Navigate to Dashboard while reconnecting
    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');

    // Reconnect succeeds while on Dashboard
    await act(async () => {
      fakeSocket.connected = true;
      fakeSocket.trigger('connect');
    });
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });

    // Navigate back to Study Room -> still in room, the region says so
    await user.click(screen.getAllByRole('button', { name: /Study Room/i })[0]);
    await waitFor(() => expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint'));
    expect(screen.getByRole('status')).toHaveTextContent('You are back in the room.');
    expect(screen.getByRole('status')).not.toHaveTextContent('Connection lost. Reconnecting...');
  });

  it('shows phase and pomodoro controls only while controllerUserId is me, and keeps Close host-only', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    // Initially user-1 is both host and controller
    expect(screen.getByTitle('Start Pomodoro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^PROBLEM$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Close$/i })).toBeInTheDocument();

    // Controller moves to user-2 -> phase & pomodoro controls disappear, Close stays for host
    await act(async () => {
      fakeSocket.trigger('room:controller', { roomId: 'room-1', controllerUserId: 'user-2' });
    });

    expect(screen.queryByTitle('Start Pomodoro')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^PROBLEM$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Close$/i })).toBeInTheDocument();

    // Controller returns to user-1 -> controls reappear
    await act(async () => {
      fakeSocket.trigger('room:controller', { roomId: 'room-1', controllerUserId: 'user-1' });
    });
    expect(screen.getByTitle('Start Pomodoro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^PROBLEM$/i })).toBeInTheDocument();
  });

  it('renders two tabs of another person as one tile and my own second tab as none', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    // Server sends participant:updated for Maya (new socketId = second tab) and for me (second tab)
    await act(async () => {
      fakeSocket.trigger('participant:updated', {
        roomId: 'room-1',
        participant: { ...fixtureOtherLiveParticipant, socketId: 'sock-maya-tab2' },
      });
      fakeSocket.trigger('participant:updated', {
        roomId: 'room-1',
        participant: { ...fixtureSelfLiveParticipant, socketId: 'sock-self-tab2', status: 'stuck' },
      });
    });

    // Exactly 2 video tiles (me + Maya), never 3
    expect(document.querySelectorAll('[data-slot="video-tile"]')).toHaveLength(2);
    // My status reflects the update from my other tab
    expect(screen.getByRole('button', { name: /Stuck/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('switches mic locally while offline and sends updated media on return', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    const track = { kind: 'audio', enabled: true, stop: vi.fn() };
    const originalGetUserMedia = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = vi.fn().mockResolvedValue({
      getTracks: () => [track],
      getAudioTracks: () => [track],
      getVideoTracks: () => [],
    } as unknown as MediaStream);

    fakeSocket.connectMode = 'manual';
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    const micBtn = screen.getByRole('button', { name: /Unmute microphone/i });
    await user.click(micBtn);
    // Toggled locally right away even while offline
    expect(
      await screen.findByRole('button', { name: /^Mute microphone/i }),
    ).toBeInTheDocument();
    // Did not emit participant:media while offline
    expect(fakeSocket.emitted.filter((e) => e.event === 'participant:media')).toHaveLength(0);

    // Reconnect -> room:join carries isMicOn: true
    fakeSocket.emitted.length = 0;
    await act(async () => {
      fakeSocket.connected = true;
      fakeSocket.trigger('connect');
    });
    const joinEmit = fakeSocket.emitted.find((e) => e.event === 'room:join');
    expect((joinEmit?.args[0] as { mediaState?: { isMicOn: boolean } })?.mediaState?.isMicOn).toBe(true);
    navigator.mediaDevices.getUserMedia = originalGetUserMedia;
  });

  it('shows a pending message on send, marks it Not sent on refusal without toast, and clears input at once', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    const chatInput = screen.getByPlaceholderText('Send a message...');
    await user.type(chatInput, 'Keep me on error');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    // Input clears at once and pending message appears
    expect(chatInput).toHaveValue('');
    expect(screen.getByText('Keep me on error')).toBeInTheDocument();
    expect(screen.getByText('Sending...')).toBeInTheDocument();

    // Refused ack -> marks message Not sent with reason and no toast
    await act(async () => {
      fakeSocket.answerLastAck('chat:send', {
        ok: false,
        code: 'CHAT_LOCKED',
        message: 'Chat is locked during PROBLEM phase.',
      });
    });

    expect(await screen.findByText('Not sent')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Chat is closed in the Problem phase. It opens in the next phase or in a break.',
      ),
    ).toBeInTheDocument();

    // Send another with context prefix and ok ack -> confirmed
    await user.click(screen.getByTitle('Insight'));
    await user.type(chatInput, 'Second try');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    const lastChat = fakeSocket.emitted.filter((e) => e.event === 'chat:send').pop();
    expect((lastChat?.args[0] as { body: string }).body).toBe('💡 Second try');

    await act(async () => {
      fakeSocket.answerLastAck('chat:send', { ok: true });
    });
    expect(chatInput).toHaveValue('');
  });

  it('handles kick while on Dashboard: stays on Dashboard and shows a toast', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    await user.click(screen.getAllByRole('button', { name: /Dashboard/i })[0]);
    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();

    await act(async () => {
      fakeSocket.trigger('member:removed', {
        roomId: 'room-1',
        userId: fixtureUser.id,
        reason: 'kicked',
      });
    });

    expect(window.location.pathname).toBe('/dashboard');
    expect(
      await screen.findByText('You were removed from this room. You can join it again.'),
    ).toBeInTheDocument();
  });

  it('401 on refresh goes to /login with exact message, and after login lands on the room join screen', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'Refresh session is no longer valid.' },
    });
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'fresh-after-login', user: fixtureUser },
    });

    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
    });
    expect(
      await screen.findByText('Your session has ended. Please log in again.'),
    ).toBeInTheDocument();

    // Log back in -> goes to the room's preview screen
    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByText(PREVIEW_MARKER)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint');
  });

  it('403 on refresh goes to /login with the server message', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    stub.setRoute('POST', '/api/auth/refresh', {
      status: 403,
      body: { ok: false, code: 'FORBIDDEN_TEST', message: 'Your account is suspended.' },
    });

    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
    });
    expect(await screen.findByText('Your account is suspended.')).toBeInTheDocument();
  });

  it('toggles reactions with server UUID and handles host room:close command', async () => {
    const user = userEvent.setup();
    await enterRoomViaLobby(user);

    const uuid = '3f1c7a90-4b2e-4f1a-8c3d-9e2b1a0c4d5e';
    await act(async () => {
      fakeSocket.trigger('chat:new', {
        id: uuid,
        roomId: 'room-1',
        sessionId: 'session-1',
        body: 'UUID message',
        createdAt: '2026-12-20T10:15:00.000Z',
        senderUserId: 'user-2',
        senderName: 'Maya Chen',
        senderAvatarUrl: null,
        messageType: 'text',
      });
    });

    expect(await screen.findByText('UUID message')).toBeInTheDocument();
    const reactBtns = screen.getAllByRole('button', { name: /React with 👍/i });
    await user.click(reactBtns[reactBtns.length - 1]);
    expect(fakeSocket.emitted).toContainEqual({
      event: 'reaction:send',
      args: [{ roomId: 'room-1', messageId: uuid, reaction: '👍' }],
    });

    await act(async () => {
      fakeSocket.answerLastAck('reaction:send', { ok: true });
      fakeSocket.trigger('reaction:new', {
        roomId: 'room-1',
        messageId: uuid,
        reaction: '👍',
        userId: fixtureUser.id,
        username: fixtureUser.username,
      });
    });

    await user.click(screen.getAllByRole('button', { name: /React with 👍/i }).pop()!);
    expect(fakeSocket.emitted).toContainEqual({
      event: 'reaction:remove',
      args: [{ roomId: 'room-1', messageId: uuid, reaction: '👍' }],
    });

    await user.click(screen.getByRole('button', { name: /^Close$/i }));
    expect(fakeSocket.emitted).toContainEqual({
      event: 'room:close',
      args: [{ roomId: 'room-1' }],
    });
  });

  it('unwanted join: leaving or joining room B while room A join is pending drops A and stops late camera stream', async () => {
    const user = userEvent.setup();
    let resolveJoinA!: (val: { status: number; body: unknown }) => void;
    stub.setRoute(
      'POST',
      '/api/rooms/room-1/join',
      () =>
        new Promise((resolve) => {
          resolveJoinA = resolve;
        }),
    );

    render(<App />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();

    // Start joining room A (room-1)
    await joinFromLobby(user);
    await waitFor(() => expect(stub.calls.some((c) => c.path === '/api/rooms/room-1/join')).toBe(true));
    // Go back to the lobby and click Rejoin room for room B (room-2) while A is still pending
    await user.click(screen.getByRole('button', { name: /Back to rooms/i }));
    await user.click(screen.getByRole('button', { name: /^Rejoin room$/i }));

    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    const joinB = fakeSocket.emitted.find((e) => e.event === 'room:join');
    expect((joinB?.args[0] as { roomId: string }).roomId).toBe(fixtureHistoryRoom.id);

    await act(async () => {
      fakeSocket.answerJoin({ ...fixtureSnapshot, roomId: fixtureHistoryRoom.id, sessionId: 'session-2' });
    });

    // Now room A's HTTP join resolves late -> should be dropped and room A should be left
    resolveJoinA({ status: 200, body: { ...fixtureJoinResponse, room: fixturePublicRoom } });
    await waitFor(() => {
      expect(stub.calls.some((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/leave')).toBe(
        true,
      );
    });
    expect(window.location.pathname).toBe(`/rooms/${fixtureHistoryRoom.slug}`);
  });
});
