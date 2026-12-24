import React from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import { render } from '../helpers/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import StudyRoom from '../../src/pages/StudyRoom';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixturePublicRoom,
  fixtureRoomJoinedPayload,
  fixtureUser,
} from '../helpers/fixtures';

describe('pages/StudyRoom characterization', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('study-tok');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': { status: 200, body: fixtureJoinResponse },
      'POST /api/rooms/room-1/leave': {
        status: 200,
        body: { ok: true, message: 'Left room successfully.' },
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('lists lobby rooms, joins a room, exchanges chat, controls pomodoro as host, and leaves via quiz', async () => {
    const user = userEvent.setup();

    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);

    // Lobby lists public and history rooms
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    expect(screen.getAllByText('React Architecture Clinic').length).toBeGreaterThanOrEqual(1);

    // Click Join room on public room
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));

    // Verify POST /join and room:join emit
    await waitFor(() => {
      expect(stub.calls.some((c) => c.method === 'POST' && c.path === '/api/rooms/room-1/join')).toBe(
        true,
      );
    });

    const joinEmit = fakeSocket.emitted.find((e) => e.event === 'room:join');
    expect(joinEmit).toBeDefined();
    expect(joinEmit?.args[0]).toEqual({
      roomId: 'room-1',
      sessionId: 'session-1',
      mediaState: { isMicOn: false, isCameraOn: false },
      lurk: false,
    });

    // Server pushes room:joined
    await act(async () => {
      fakeSocket.trigger('room:joined', fixtureRoomJoinedPayload);
    });

    // Participants and phase show
    expect(await screen.findAllByText('Maya Chen')).not.toHaveLength(0);
    expect(screen.getAllByText('DISCUSSION').length).toBeGreaterThanOrEqual(1);

    // Pushed chat:new shows
    await act(async () => {
      fakeSocket.trigger('chat:new', {
        id: 'msg-live-1',
        roomId: 'room-1',
        sessionId: 'session-1',
        body: 'Let us try BFS first!',
        createdAt: '2026-12-20T10:10:00.000Z',
        senderUserId: fixtureOtherUser.id,
        senderName: fixtureOtherUser.displayName,
        senderAvatarUrl: fixtureOtherUser.avatarUrl,
        messageType: 'text',
      });
    });
    expect(await screen.findByText('Let us try BFS first!')).toBeInTheDocument();

    // Empty chat emits nothing
    const chatInput = screen.getByPlaceholderText('Send a message...');
    const chatForm = chatInput.closest('form')!;
    const submitBtn = chatForm.querySelector('button[type="submit"]') as HTMLButtonElement;
    await user.click(submitBtn);
    expect(fakeSocket.emitted.filter((e) => e.event === 'chat:send')).toHaveLength(0);

    // Non-empty chat emits chat:send
    await user.type(chatInput, 'Sounds good!');
    await user.click(submitBtn);
    const chatEmits = fakeSocket.emitted.filter((e) => e.event === 'chat:send');
    expect(chatEmits).toHaveLength(1);
    expect(chatEmits[0].args[0]).toEqual({
      roomId: 'room-1',
      sessionId: 'session-1',
      body: 'Sounds good!',
    });

    // Host pomodoro start emits pomodoro:start
    await user.click(screen.getByTitle('Start Pomodoro'));
    await user.click(screen.getByRole('menuitem', { name: /Focus \(25m\)/i }));
    const pomoStart = fakeSocket.emitted.find((e) => e.event === 'pomodoro:start');
    expect(pomoStart?.args[0]).toEqual({
      roomId: 'room-1',
      sessionId: 'session-1',
      cycleType: 'focus',
      durationMinutes: 25,
    });

    // After pomodoro:sync (running), countdown shows and pause/resume/cancel emit
    await act(async () => {
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 10 * 60 * 1000,
        remainingMs: null,
      });
    });

    const countdownMatches = await screen.findAllByText(/10:00|09:59/);
    expect(countdownMatches.length).toBeGreaterThanOrEqual(1);

    // Pause button is inside the pomodoro pill (first button next to countdown)
    const pomoPill = countdownMatches[0].closest('div')!;
    const pillButtons = pomoPill.querySelectorAll('button');
    expect(pillButtons.length).toBe(2);

    // Click pause
    await user.click(pillButtons[0]);
    expect(fakeSocket.emitted.some((e) => e.event === 'pomodoro:pause')).toBe(true);

    // Server syncs paused state, then click resume
    await act(async () => {
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'paused',
        endsAt: null,
        remainingMs: 5 * 60 * 1000,
      });
    });
    const pausedMatches = await screen.findAllByText(/05:00/);
    expect(pausedMatches.length).toBeGreaterThanOrEqual(1);

    const pausedPillButtons = pausedMatches[0].closest('div')!.querySelectorAll('button');
    await user.click(pausedPillButtons[0]);
    expect(fakeSocket.emitted.some((e) => e.event === 'pomodoro:resume')).toBe(true);

    // Click cancel
    await user.click(pausedPillButtons[1]);
    expect(fakeSocket.emitted.some((e) => e.event === 'pomodoro:cancel')).toBe(true);

    // Leave shows quiz modal, then Skip emits room:leave and calls POST /leave
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    expect(await screen.findByText('Quick Post-Session Check')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Skip$/i }));

    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:leave')).toBe(true);
      expect(
        stub.calls.some(
          (c) =>
            c.method === 'POST' &&
            c.path === '/api/rooms/room-1/leave' &&
            (c.jsonBody as { sessionId?: string })?.sessionId === 'session-1',
        ),
      ).toBe(true);
    });
  });

  it('hides host controls for non-host participants', async () => {
    const user = userEvent.setup();
    // fixturePublicRoom is hosted by user-1; join as fixtureOtherUser (user-2)
    stub.setRoute('POST', '/api/rooms/room-1/join', {
      status: 200,
      body: {
        ...fixtureJoinResponse,
        room: { ...fixturePublicRoom, hostUserId: 'user-1', participantCount: 0 },
      },
    });

    render(<StudyRoom currentUser={fixtureOtherUser} onRequireLogin={() => {}} />);

    await screen.findByText('DSA - Graph Sprint');
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));

    await act(async () => {
      fakeSocket.trigger('room:joined', fixtureRoomJoinedPayload);
    });

    expect(screen.queryByTitle('Start Pomodoro')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Close$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^PROBLEM$/i })).not.toBeInTheDocument();
  });
});
