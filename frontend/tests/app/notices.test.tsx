import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UnlockedAchievement } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import { Toaster } from '../../src/components/ui/sonner';
import { LiveProvider, useNotice } from '../../src/features/live';
import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  emit,
  endTimer,
  installAppStub,
  makeQuestion,
  renderAt,
  ROOM_PATH,
  runningTimer,
  sendTimer,
} from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

function award(code: string, name: string): UnlockedAchievement {
  return { code, name, description: `${name} earned.`, rarity: 'common' };
}

describe('Notices and achievements on the live connection', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    stub = installAppStub();
    stub.setRoute('POST', '/api/auth/logout', { status: 200, body: { ok: true, message: 'Logged out.' } });
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'tok-user-2', user: fixtureOtherUser },
    });
    media = mockMedia();
  });

  afterEach(() => {
    toast.dismiss();
    media.restore();
    setAccessToken(null);
    stub.restore();
  });

  it('shows an achievement on Explore without a stay', async () => {
    renderAt('/explore');
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(pool.openSockets()).toHaveLength(1);

    await emit(pool.live, 'achievement:unlocked', award('EXPLORE_AWARD', 'Explorer Badge'));
    expect(await screen.findByText('Explorer Badge')).toBeInTheDocument();
  });

  it('shows an achievement in a room from the live socket only, once per code, and again for the next user', async () => {
    const user = userEvent.setup();
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room);
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    // Sent on room socket -> ignored
    await emit(pool.room, 'achievement:unlocked', award('ROOM_ONLY', 'Room Only'));
    expect(screen.queryByText('Room Only')).not.toBeInTheDocument();

    // Sent twice on live socket -> shown once
    await emit(pool.live, 'achievement:unlocked', award('FIRST_ROOM', 'First Room'));
    await emit(pool.live, 'achievement:unlocked', award('FIRST_ROOM', 'First Room'));
    expect(await screen.findAllByText('First Room')).toHaveLength(1);

    // Log out and log in as next user -> same code shows again
    toast.dismiss();
    await user.click(screen.getByRole('button', { name: /Logout|Sign out/i }));
    await waitFor(() => expect(window.location.pathname).toBe('/'));

    await user.click(screen.getByRole('button', { name: /^Login$/i }));
    await user.type(screen.getByPlaceholderText('you@example.com'), fixtureOtherUser.email);
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));
    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();

    await emit(pool.live, 'achievement:unlocked', award('FIRST_ROOM', 'First Room'));
    expect(await screen.findByText('First Room')).toBeInTheDocument();
  });

  it('holds notices in Focus Mode, flushes two in order after focus ends, and shows errors at once', async () => {
    const user = userEvent.setup();
    renderAt(ROOM_PATH);
    await enterThroughPreview(user);
    await answerJoin(pool.room, {
      questions: [makeQuestion('q-1')],
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    // Queue a vote so we can refuse it during Focus Mode
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    await user.click(screen.getByRole('button', { name: /Vote.*Question q-1/i }));

    await sendTimer(pool.room, runningTimer('focus'));

    // Two achievements during Focus Mode -> held
    await emit(pool.live, 'achievement:unlocked', award('ORDER_1', 'First Held Notice'));
    await emit(pool.live, 'achievement:unlocked', award('ORDER_2', 'Second Held Notice'));
    expect(screen.queryByText('First Held Notice')).not.toBeInTheDocument();
    expect(screen.queryByText('Second Held Notice')).not.toBeInTheDocument();

    // Error of own action during Focus Mode -> shows at once
    await act(async () => {
      pool.room.answerLastAck('question:vote', {
        ok: false,
        code: 'QUESTION_NOT_FOUND',
        message: 'Question not found.',
      });
    });
    expect(await screen.findByText(/no longer available/i)).toBeInTheDocument();
    expect(screen.queryByText('First Held Notice')).not.toBeInTheDocument();

    // End focus -> both held notices appear in order, each once (Sonner prepends newer toasts)
    const customSpy = vi.spyOn(toast, 'custom');
    try {
      await endTimer(pool.room);
      const first = await screen.findByText('First Held Notice');
      const second = await screen.findByText('Second Held Notice');
      expect(screen.getAllByText('First Held Notice')).toHaveLength(1);
      expect(screen.getAllByText('Second Held Notice')).toHaveLength(1);
      expect(customSpy).toHaveBeenCalledTimes(2);
      expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    } finally {
      customSpy.mockRestore();
    }
  });

  it('useNotice holds notices while held=true, flushes in order on held=false, and drops on logout', async () => {
    setAccessToken('tok-notice');
    const shown: string[] = [];
    let fire!: (notice: string | (() => void)) => void;

    function NoticeTrigger() {
      const showNotice = useNotice();
      fire = showNotice;
      return null;
    }

    const { rerender } = render(
      <>
        <LiveProvider currentUser={fixtureUser} held={true}>
          <NoticeTrigger />
        </LiveProvider>
        <Toaster />
      </>,
    );

    act(() => {
      fire(() => shown.push('one'));
      fire(() => shown.push('two'));
    });
    expect(shown).toEqual([]);

    rerender(
      <>
        <LiveProvider currentUser={fixtureUser} held={false}>
          <NoticeTrigger />
        </LiveProvider>
        <Toaster />
      </>,
    );
    expect(shown).toEqual(['one', 'two']);

    // Held notice dropped when user logs out (even as held becomes false simultaneously)
    rerender(
      <>
        <LiveProvider currentUser={fixtureUser} held={true}>
          <NoticeTrigger />
        </LiveProvider>
        <Toaster />
      </>,
    );
    act(() => {
      fire(() => shown.push('dropped'));
    });
    rerender(
      <>
        <LiveProvider currentUser={null} held={false}>
          <NoticeTrigger />
        </LiveProvider>
        <Toaster />
      </>,
    );
    expect(shown).toEqual(['one', 'two']);
  });
});
