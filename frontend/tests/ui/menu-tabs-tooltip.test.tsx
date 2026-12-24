import React, { useState } from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureSelfLiveParticipant,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import Sidebar from '../../src/components/layout/Sidebar';
import Login from '../../src/pages/Login';
import StudyRoom from '../helpers/room';
import { setAccessToken } from '../../src/lib/http';
import { QUIZ_QUESTIONS } from '../../src/features/room/constants';
import type { AuthMode } from '../../src/types/ui';

function LoginTabsHarness() {
  const [mode, setMode] = useState<AuthMode>('login');
  return (
    <Login
      mode={mode}
      onModeChange={setMode}
      onBack={() => {}}
      onSubmit={async () => {}}
      isSubmitting={false}
      errorMessage=""
    />
  );
}

describe('UI Menu, Tabs, Tooltip, and aria-pressed (Spec 021)', () => {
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

  async function enterActiveRoom(user: ReturnType<typeof userEvent.setup>) {
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} isActive={true} />);
    await screen.findByText('DSA - Graph Sprint');
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });
    await screen.findByText('Live Chat');
  }

  it('Pomodoro menu opens by keyboard, navigates presets with arrows, emits pomodoro:start on Enter, and closes on Escape returning focus', async () => {
    const user = userEvent.setup();
    await enterActiveRoom(user);

    const trigger = screen.getByTitle('Start Pomodoro');
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    // Open with ArrowDown, then Escape returns focus to trigger
    trigger.focus();
    await user.keyboard('{ArrowDown}');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('menuitem', { name: /Focus \(25m\)/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('menuitem', { name: /Focus \(25m\)/i })).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);

    // Open with Enter, move to Short Break (5m) with ArrowDown, pick with Enter
    await user.keyboard('{Enter}');
    await screen.findByRole('menuitem', { name: /Focus \(25m\)/i });
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');

    await waitFor(() => {
      const startEmit = fakeSocket.emitted.find((e) => e.event === 'pomodoro:start');
      expect(startEmit).toBeDefined();
      expect(startEmit?.args[0]).toEqual({
        roomId: 'room-1',
        sessionId: 'session-1',
        cycleType: 'short_break',
        durationMinutes: 5,
      });
    });
  });

  it('Login tabs switch with Left and Right arrows, keep focus on the active tab, and preserve typed form values', async () => {
    const user = userEvent.setup();
    render(<LoginTabsHarness />);

    expect(screen.getByRole('tablist')).toBeInTheDocument();
    const loginTab = screen.getByRole('tab', { name: /^Login$/i });
    const registerTab = screen.getByRole('tab', { name: /^Register$/i });
    expect(loginTab).toHaveAttribute('aria-selected', 'true');
    expect(registerTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tabpanel')).toContainElement(screen.getByText('Welcome back'));

    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');

    loginTab.focus();
    await user.keyboard('{ArrowRight}');

    expect(registerTab).toHaveAttribute('aria-selected', 'true');
    expect(loginTab).toHaveAttribute('aria-selected', 'false');
    expect(document.activeElement).toBe(registerTab);
    expect(screen.getByRole('tabpanel')).toContainElement(screen.getByText('Create your identity'));
    expect(screen.getByPlaceholderText('you@example.com')).toHaveValue('alex@example.com');
    expect(screen.getByPlaceholderText('Minimum 8 characters')).toHaveValue('password123');

    await user.keyboard('{ArrowLeft}');
    expect(loginTab).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(loginTab);
    expect(screen.getByPlaceholderText('you@example.com')).toHaveValue('alex@example.com');
  });

  it('Sidebar tooltip shows on keyboard focus and hides on Escape while keeping button accessible names', async () => {
    const user = userEvent.setup();
    render(<Sidebar currentScreen="explore" setScreen={vi.fn()} onLogout={vi.fn()} />);

    const dashboardBtns = screen.getAllByRole('button', { name: /^Dashboard$/i });
    expect(dashboardBtns.length).toBeGreaterThanOrEqual(1);
    const desktopDashboard = dashboardBtns[0];

    // Focus desktop Dashboard button via keyboard Tab
    desktopDashboard.focus();
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Dashboard');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });

  it('sets aria-pressed on phase buttons, my-status buttons, chat context buttons, and quiz answers', async () => {
    const user = userEvent.setup();
    await enterActiveRoom(user);

    // 1. Host phase buttons (fixtureRoomJoinedPayload sets phase to DISCUSSION)
    expect(screen.getByRole('button', { name: /^DISCUSSION$/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /^PROBLEM$/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /^SOLUTION$/i })).toHaveAttribute('aria-pressed', 'false');

    // 2. My-status buttons (initial status is reading)
    const codingBtn = screen.getByRole('button', { name: /Coding/i });
    const readingBtn = screen.getByRole('button', { name: /Reading/i });
    const stuckBtn = screen.getByRole('button', { name: /Stuck/i });
    expect(readingBtn).toHaveAttribute('aria-pressed', 'true');
    expect(codingBtn).toHaveAttribute('aria-pressed', 'false');
    expect(stuckBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(codingBtn);
    await act(async () => {
      fakeSocket.answerLastAck('participant:status', { ok: true });
      fakeSocket.trigger('participant:updated', {
        roomId: 'room-1',
        participant: { ...fixtureSelfLiveParticipant, status: 'coding' },
      });
    });
    expect(codingBtn).toHaveAttribute('aria-pressed', 'true');
    expect(readingBtn).toHaveAttribute('aria-pressed', 'false');

    // 3. Chat context buttons (chat unlocked in DISCUSSION)
    const chatBtn = screen.getByTitle('Chat');
    const hintBtn = screen.getByTitle('Insight');
    const questionBtn = screen.getByTitle('Question');
    expect(chatBtn).toHaveAttribute('aria-pressed', 'true');
    expect(hintBtn).toHaveAttribute('aria-pressed', 'false');
    expect(questionBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(hintBtn);
    expect(hintBtn).toHaveAttribute('aria-pressed', 'true');
    expect(chatBtn).toHaveAttribute('aria-pressed', 'false');

    // 4. Quiz answers
    await user.click(screen.getByRole('button', { name: /^Leave$/i }));
    await screen.findByRole('dialog', { name: /Quick Post-Session Check/i });
    const firstOpt = screen.getByRole('button', { name: QUIZ_QUESTIONS[0].options[0] });
    const secondOpt = screen.getByRole('button', { name: QUIZ_QUESTIONS[0].options[1] });
    expect(firstOpt).toHaveAttribute('aria-pressed', 'false');
    expect(secondOpt).toHaveAttribute('aria-pressed', 'false');

    await user.click(firstOpt);
    expect(firstOpt).toHaveAttribute('aria-pressed', 'true');
    expect(secondOpt).toHaveAttribute('aria-pressed', 'false');
  });
});
