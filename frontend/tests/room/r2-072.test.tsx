import React from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomSnapshot } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import StudyRoom from '../helpers/room';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

describe('Spec 072: Exam sprint timers', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    setAccessToken('tok-072');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-072-refreshed', user: fixtureUser },
      },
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
    window.localStorage.clear();
    stub.restore();
    vi.restoreAllMocks();
  });

  async function enterRoom(
    user: ReturnType<typeof userEvent.setup>,
    snapshotOverrides: Partial<RoomSnapshot> = {},
  ) {
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await joinFromLobby(user);
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({
        ...fixtureSnapshot,
        ...snapshotOverrides,
      });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  it('offers 50m and 90m focus choices beside Focus (25m) and breaks with unique keys, keyboard navigation, focus return, and no auto-start', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    await enterRoom(user, { timer: null });

    // Never auto-starts a timer upon entering
    expect(fakeSocket.emitted.filter((e) => e.event === 'pomodoro:start')).toHaveLength(0);

    const trigger = screen.getByRole('button', { name: 'Start Pomodoro' });
    trigger.focus();
    await user.keyboard('{ArrowDown}');

    const items = await screen.findAllByRole('menuitem');
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      'Focus (25m)',
      'Short break (5m)',
      'Long break (15m)',
      'Study sprint (50m)',
      'Exam sprint (90m)',
    ]);

    // Escape closes menu and returns focus to trigger
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('menuitem', { name: /Study sprint \(50m\)/i })).toBeNull();
    });
    expect(document.activeElement).toBe(trigger);

    // Re-open by keyboard, arrow to Study sprint (50m), and dispatch exactly one focus command
    await user.keyboard('{Enter}');
    await screen.findByRole('menuitem', { name: /Study sprint \(50m\)/i });
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');

    await waitFor(() => {
      const starts = fakeSocket.emitted.filter((e) => e.event === 'pomodoro:start');
      expect(starts).toHaveLength(1);
      expect(starts[0]?.args[0]).toEqual({
        roomId: 'room-1',
        sessionId: 'session-1',
        cycleType: 'focus',
        durationMinutes: 50,
      });
    });

    // Does not emit media changes on menu selection
    expect(fakeSocket.emitted.filter((e) => e.event === 'participant:media')).toHaveLength(0);

    // No React duplicate-key warnings
    const keyWarnings = errorSpy.mock.calls.filter((args) =>
      args.some((arg) => typeof arg === 'string' && /same key|unique "key"/i.test(arg)),
    );
    expect(keyWarnings).toHaveLength(0);
  });

  it('dispatches 90m Exam sprint, displays confirmed server countdown, supports pause/resume/cancel, and starts another preset after cancel', async () => {
    const user = userEvent.setup();
    await enterRoom(user, { timer: null });

    await user.click(screen.getByRole('button', { name: 'Start Pomodoro' }));
    await user.click(await screen.findByRole('menuitem', { name: /Exam sprint \(90m\)/i }));

    await waitFor(() => {
      const starts = fakeSocket.emitted.filter((e) => e.event === 'pomodoro:start');
      expect(starts).toHaveLength(1);
      expect(starts[0]?.args[0]).toEqual({
        roomId: 'room-1',
        sessionId: 'session-1',
        cycleType: 'focus',
        durationMinutes: 90,
      });
    });

    // Confirmed server display only: no countdown until pomodoro:sync arrives
    expect(screen.queryByRole('button', { name: 'Pause Pomodoro' })).toBeNull();

    await act(async () => {
      fakeSocket.answerLastAck('pomodoro:start', { ok: true });
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 90 * 60 * 1000,
        remainingMs: null,
      });
    });

    expect((await screen.findAllByText(/90:00|89:59/)).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Focus', { exact: true }).length).toBeGreaterThanOrEqual(1);

    // Pause
    await user.click(screen.getByRole('button', { name: 'Pause Pomodoro' }));
    expect(fakeSocket.emitted.filter((e) => e.event === 'pomodoro:pause')).toHaveLength(1);
    await act(async () => {
      fakeSocket.answerLastAck('pomodoro:pause', { ok: true });
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'paused',
        endsAt: null,
        remainingMs: (89 * 60 + 30) * 1000,
      });
    });

    expect((await screen.findAllByText('89:30')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: 'Resume Pomodoro' })).toBeInTheDocument();

    // Resume
    await user.click(screen.getByRole('button', { name: 'Resume Pomodoro' }));
    expect(fakeSocket.emitted.filter((e) => e.event === 'pomodoro:resume')).toHaveLength(1);
    await act(async () => {
      fakeSocket.answerLastAck('pomodoro:resume', { ok: true });
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + (89 * 60 + 30) * 1000,
        remainingMs: null,
      });
    });

    expect(await screen.findByRole('button', { name: 'Pause Pomodoro' })).toBeInTheDocument();

    // Cancel
    await user.click(screen.getByRole('button', { name: 'Cancel Pomodoro' }));
    expect(fakeSocket.emitted.filter((e) => e.event === 'pomodoro:cancel')).toHaveLength(1);
    await act(async () => {
      fakeSocket.answerLastAck('pomodoro:cancel', { ok: true });
      fakeSocket.trigger('pomodoro:ended', { roomId: 'room-1' });
    });

    // Start another preset (50m) after cancellation
    const startBtn = await screen.findByRole('button', { name: 'Start Pomodoro' });
    await user.click(startBtn);
    await user.click(await screen.findByRole('menuitem', { name: /Study sprint \(50m\)/i }));

    await waitFor(() => {
      const starts = fakeSocket.emitted.filter((e) => e.event === 'pomodoro:start');
      expect(starts).toHaveLength(2);
      expect(starts[1]?.args[0]).toEqual({
        roomId: 'room-1',
        sessionId: 'session-1',
        cycleType: 'focus',
        durationMinutes: 50,
      });
    });

    await act(async () => {
      fakeSocket.answerLastAck('pomodoro:start', { ok: true });
      fakeSocket.trigger('pomodoro:sync', {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 50 * 60 * 1000,
        remainingMs: null,
      });
    });

    expect((await screen.findAllByText(/50:00|49:59/)).length).toBeGreaterThanOrEqual(1);
  });

  it('recovers cleanly when pomodoro:start is rejected by the server', async () => {
    const user = userEvent.setup();
    await enterRoom(user, { timer: null });

    await user.click(screen.getByRole('button', { name: 'Start Pomodoro' }));
    await user.click(await screen.findByRole('menuitem', { name: /Study sprint \(50m\)/i }));

    await waitFor(() => {
      expect(fakeSocket.emitted.filter((e) => e.event === 'pomodoro:start')).toHaveLength(1);
    });

    await act(async () => {
      fakeSocket.answerLastAck('pomodoro:start', {
        ok: false,
        code: 'INVALID_STATE',
        message: 'Could not start timer.',
      });
    });

    // No unconfirmed timer rendered; Start Pomodoro remains usable for retry
    expect(screen.queryByRole('button', { name: 'Pause Pomodoro' })).toBeNull();
    const retryTrigger = screen.getByRole('button', { name: 'Start Pomodoro' });
    await user.click(retryTrigger);
    await user.click(await screen.findByRole('menuitem', { name: /Exam sprint \(90m\)/i }));

    await waitFor(() => {
      const starts = fakeSocket.emitted.filter((e) => e.event === 'pomodoro:start');
      expect(starts).toHaveLength(2);
      expect(starts[1]?.args[0]).toEqual({
        roomId: 'room-1',
        sessionId: 'session-1',
        cycleType: 'focus',
        durationMinutes: 90,
      });
    });
  });

  it('preserves permission checks: observers and non-controllers never see timer start or control actions', async () => {
    const user = userEvent.setup();
    await enterRoom(user, {
      isLurker: true,
      controllerUserId: 'user-2',
      timer: {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 50 * 60 * 1000,
        remainingMs: null,
      },
    });

    expect((await screen.findAllByText(/50:00|49:59/)).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Start Pomodoro' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause Pomodoro' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resume Pomodoro' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel Pomodoro' })).toBeNull();

    // Even when timer ends, observer still gets no start button
    await act(async () => {
      fakeSocket.trigger('pomodoro:ended', { roomId: 'room-1' });
    });
    expect(screen.queryByRole('button', { name: 'Start Pomodoro' })).toBeNull();
  });
});
