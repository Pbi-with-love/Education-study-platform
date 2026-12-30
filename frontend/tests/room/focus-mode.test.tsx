import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { RoomSnapshot } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>();
  const { createFakeLiveKitAdapter } = await import('../helpers/fake-livekit');
  return { ...actual, createLiveKitRoomAdapter: createFakeLiveKitAdapter };
});

import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  dropAndReturn,
  emit,
  endTimer,
  installAppStub,
  makeQuestion,
  renderAt,
  ROOM_PATH,
  runningTimer,
  sendTimer,
  sent,
} from '../helpers/app';
import { enterThroughPreview, joinFromLobby } from '../helpers/entry';
import { mockMedia } from '../helpers/media';

const SAID_WITH_MIC = 'Focus started. Chat is folded and your mic is off.';
const SAID_WITHOUT_MIC = 'Focus started. Chat is folded.';

const rail = () => screen.queryByRole('group', { name: 'Chat and questions' });
const focusSwitch = () => screen.getByRole('switch', { name: 'Focus Mode' });
const region = () => screen.getByRole('status');
const chatInput = () => screen.getByPlaceholderText('Send a message...');
const mobileTab = (name: string, pressed: boolean) =>
  screen.getByRole('button', { name, pressed });

function award(code: string, name: string) {
  return { code, name, description: `${name} description.`, rarity: 'common' as const };
}

describe('spec 028: Focus Mode', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    pool.reset();
    window.localStorage.clear();
    stub = installAppStub();
    media = mockMedia();
    user = userEvent.setup();
  });

  afterEach(() => {
    toast.dismiss();
    media.restore();
    setAccessToken(null);
    stub.restore();
  });

  async function enter(snapshot: Partial<RoomSnapshot> = {}, silent = false) {
    const view = renderAt(ROOM_PATH);
    await enterThroughPreview(user, { silent });
    await answerJoin(pool.room, { isLurker: silent, ...snapshot });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
    return view;
  }

  async function micOn() {
    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-focus-tok',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId: '11111111-1111-4111-8111-111111111111',
          mediaEpoch: 1,
        },
      });
    });
    await user.click(await screen.findByRole('button', { name: /^Mic off$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:source', {
        ok: true,
        data: { status: 'active', revision: 1 },
      });
    });
    await screen.findByRole('button', { name: /^Mic on$/i });
    pool.room.emitted.length = 0;
  }

  it('folds chat and switches the mic off once when a focus starts', async () => {
    await enter();
    await micOn();
    expect(rail()).not.toBeInTheDocument();

    await sendTimer(pool.room, runningTimer('focus'));

    const bar = rail()!;
    expect(bar).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Chat' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(bar).getByRole('button', { name: 'Questions' })).toHaveAttribute('aria-expanded', 'false');
    expect(focusSwitch()).toBeChecked();
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();
    expect(sent(pool.room, 'media:source')).toContainEqual(
      expect.objectContaining({ source: 'microphone', enabled: false }),
    );
    expect(region()).toHaveTextContent(SAID_WITH_MIC);
  });

  it('folds on entering during a focus and says nothing about a mic that was off', async () => {
    await enter({ timer: runningTimer('focus') });

    expect(rail()).toBeInTheDocument();
    expect(region()).toHaveTextContent(SAID_WITHOUT_MIC);
    expect(region()).not.toHaveTextContent('mic');
    expect(sent(pool.room, 'media:source')).toHaveLength(0);
  });

  it('shows no switch without a timer and does not fold on a break', async () => {
    await enter();
    expect(screen.queryByRole('switch', { name: 'Focus Mode' })).not.toBeInTheDocument();

    await sendTimer(pool.room, runningTimer('short_break'));
    expect(focusSwitch()).toBeInTheDocument();
    expect(rail()).not.toBeInTheDocument();
  });

  it('moves a phone from the Chat or Questions tab to Video, keeping the draft', async () => {
    await enter();
    await user.click(mobileTab('Chat', false));
    await user.type(chatInput(), 'half a thought');

    await sendTimer(pool.room, runningTimer('focus'));

    expect(mobileTab('Video', true)).toBeInTheDocument();
    expect(chatInput()).toHaveValue('half a thought');

    // tapping the tab opens it again
    await user.click(mobileTab('Chat', false));
    expect(mobileTab('Chat', true)).toBeInTheDocument();
    expect(rail()).not.toBeInTheDocument();
  });

  it('keeps the chat, ask and answer drafts while folded', async () => {
    await enter({ questions: [makeQuestion('q-1')] });
    await user.type(chatInput(), 'chat draft');
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    const questions = screen.getByRole('region', { name: 'Questions' });
    await user.type(within(questions).getByLabelText(/Ask a question/i), 'ask draft');
    await user.click(within(questions).getByRole('button', { name: /0 answers/i }));
    await user.type(within(questions).getByLabelText(/Write an answer/i), 'answer draft');

    await sendTimer(pool.room, runningTimer('focus'));
    await endTimer(pool.room);

    expect(chatInput()).toHaveValue('chat draft');
    expect(within(questions).getByLabelText(/Ask a question/i)).toHaveValue('ask draft');
    expect(within(questions).getByLabelText(/Write an answer/i)).toHaveValue('answer draft');
  });

  it('moves keyboard focus to the bar button when the focused chat folds', async () => {
    await enter();
    await user.click(chatInput());

    await sendTimer(pool.room, runningTimer('focus'));

    expect(within(rail()!).getByRole('button', { name: 'Chat' })).toHaveFocus();
  });

  it('hides the question count while it holds and shows it after', async () => {
    await enter({ questions: [makeQuestion('q-1')] });
    expect(screen.getByRole('tab', { name: /Questions.*1/i })).toBeInTheDocument();

    await sendTimer(pool.room, runningTimer('focus'));
    expect(screen.queryByRole('tab', { name: /Questions.*1/i })).not.toBeInTheDocument();
    expect(within(rail()!).getByRole('button', { name: 'Questions' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Questions.*1/i })).not.toBeInTheDocument();

    await endTimer(pool.room);
    expect(screen.getByRole('tab', { name: /Questions.*1/i })).toBeInTheDocument();
  });

  it('holds achievement toasts and shows each once when the focus ends', async () => {
    await enter({ timer: runningTimer('focus') });

    await emit(pool.live, 'achievement:unlocked', award('HELD_ONE', 'Held One'));
    await emit(pool.live, 'achievement:unlocked', award('HELD_TWO', 'Held Two'));
    expect(screen.queryByText('Held One')).not.toBeInTheDocument();
    expect(screen.queryByText('Held Two')).not.toBeInTheDocument();

    await endTimer(pool.room);
    expect(await screen.findByText('Held One')).toBeInTheDocument();
    expect(screen.getAllByText('Held One')).toHaveLength(1);
    expect(screen.getAllByText('Held Two')).toHaveLength(1);
  });

  it('shows held toasts when the stay ends during the focus', async () => {
    await enter({ timer: runningTimer('focus') });
    await emit(pool.live, 'achievement:unlocked', award('HELD_LEAVE', 'Held Leave'));
    expect(screen.queryByText('Held Leave')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Leave room$/i }));

    expect(await screen.findByText('Held Leave')).toBeInTheDocument();
  });

  it('does not hold the error of an own command', async () => {
    await enter({ questions: [makeQuestion('q-1')] });
    await user.click(screen.getByRole('tab', { name: /Questions/i }));
    await user.click(screen.getByRole('button', { name: /Vote.*Question q-1/i }));
    await sendTimer(pool.room, runningTimer('focus'));

    await act(async () => {
      pool.room.answerLastAck('question:vote', {
        ok: false,
        code: 'QUESTION_NOT_FOUND',
        message: 'Question not found.',
      });
    });

    expect(await screen.findByText(/no longer available/i)).toBeInTheDocument();
  });

  it('shows the connection strip during a focus', async () => {
    await enter({ timer: runningTimer('focus') });
    pool.room.connectMode = 'manual';
    await act(async () => {
      pool.room.connected = false;
      pool.room.trigger('disconnect', 'transport close');
    });
    expect(await screen.findByText('Connection lost. Reconnecting...')).toBeInTheDocument();
  });

  it.each([
    ['pauses', () => sendTimer(pool.room, runningTimer('focus', { status: 'paused', endsAt: null }))],
    ['ends or is cancelled', () => endTimer(pool.room)],
  ])('unfolds when the focus %s and leaves the mic off', async (_name, stop) => {
    await enter();
    await micOn();
    await sendTimer(pool.room, runningTimer('focus'));
    pool.room.emitted.length = 0;

    await stop();

    expect(rail()).not.toBeInTheDocument();
    expect(region()).toHaveTextContent('Focus is over.');
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();
    expect(sent(pool.room, 'media:source')).toHaveLength(0);
  });

  it('says that chat is open when the focus runs into a break', async () => {
    await enter({ phase: 'PROBLEM', timer: runningTimer('focus') });

    await sendTimer(pool.room, runningTimer('short_break'));

    expect(rail()).not.toBeInTheDocument();
    expect(region()).toHaveTextContent('Focus is over. Short break started. Chat is open.');
    expect(chatInput()).toBeEnabled();
  });

  it('leaves an opened panel open and a switched-on mic on until the next focus', async () => {
    const timer = runningTimer('focus');
    await enter({ timer });

    await user.click(within(rail()!).getByRole('button', { name: 'Chat' }));
    expect(rail()).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^Chat$/i })).toHaveFocus();
    await micOn();

    await sendTimer(pool.room, { ...timer, remainingMs: 60_000 });
    await emit(pool.room, 'room:phase:changed', { roomId: 'room-1', phase: 'SOLUTION' });
    expect(rail()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mic on$/i })).toBeInTheDocument();

    await endTimer(pool.room);
    await sendTimer(pool.room, runningTimer('focus', { endsAt: Date.now() + 50 * 60_000 }));
    expect(rail()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();
  });

  it('does nothing again after a reconnect in the same focus, and folds for another one', async () => {
    const timer = runningTimer('focus');
    await enter({ timer });
    await user.click(within(rail()!).getByRole('button', { name: 'Chat' }));
    await micOn();

    // Spec 087: socket disconnect ends the call (click-only rejoin); Focus Mode still remembers
    // this focus cycle and must not re-fold the chat panel on reconnect.
    await dropAndReturn(pool.room, { timer });
    expect(rail()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Join video$/i })).toBeInTheDocument();

    await micOn();
    await sendTimer(pool.room, runningTimer('focus', { endsAt: Date.now() + 50 * 60_000 }));
    expect(rail()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();

    await user.click(within(rail()!).getByRole('button', { name: 'Chat' }));
    await dropAndReturn(pool.room, {
      timer: runningTimer('focus', { endsAt: Date.now() + 60 * 60_000 }),
    });
    expect(rail()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();
  });

  it('switched off: unfolds at once, sends nothing, ignores the next focus and is remembered', async () => {
    await enter({ timer: runningTimer('focus') });
    pool.room.emitted.length = 0;

    await user.click(focusSwitch());
    expect(focusSwitch()).not.toBeChecked();
    expect(rail()).not.toBeInTheDocument();
    expect(pool.room.emitted).toHaveLength(0);

    await endTimer(pool.room);
    await sendTimer(pool.room, runningTimer('focus', { endsAt: Date.now() + 50 * 60_000 }));
    expect(rail()).not.toBeInTheDocument();
    expect(region()).toHaveTextContent('Focus started.');

    // next stay: still off
    cleanup();
    pool.reset();
    window.history.pushState(null, '', '/rooms');
    await enter({ timer: runningTimer('focus') });
    expect(focusSwitch()).not.toBeChecked();
    expect(rail()).not.toBeInTheDocument();

    // on again in the middle of a focus is like entering now (and resets the memory)
    await user.click(focusSwitch());
    expect(rail()).toBeInTheDocument();
  });

  it('keeps the switch off until reload when storage is blocked', async () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    try {
      await enter({ timer: runningTimer('focus') });
      await user.click(focusSwitch());
      await user.click(screen.getByRole('button', { name: /^Leave room$/i }));
      await user.click(await screen.findByRole('button', { name: /Back to rooms/i }));

      await joinFromLobby(user);
      await answerJoin(pool.room, { timer: runningTimer('focus') });

      expect(await screen.findByRole('switch', { name: 'Focus Mode' })).not.toBeChecked();
      expect(rail()).not.toBeInTheDocument();
      await user.click(focusSwitch());
    } finally {
      set.mockRestore();
      get.mockRestore();
    }
  });

  it('only folds for a viewer', async () => {
    await enter({ timer: runningTimer('focus') }, true);

    expect(rail()).toBeInTheDocument();
    expect(sent(pool.room, 'media:source')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /microphone/i })).not.toBeInTheDocument();
    await endTimer(pool.room);
    await waitFor(() => expect(rail()).not.toBeInTheDocument());
  });

  it('switches off a pending mic when permission arrives during the focus', async () => {
    media.restore();
    media = mockMedia({ hold: true });
    await enter();
    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(pool.room.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      pool.room.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-focus-hold-tok',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId: '11111111-1111-4111-8111-111111111112',
          mediaEpoch: 1,
        },
      });
    });
    await user.click(await screen.findByRole('button', { name: /^Mic off$/i }));
    await waitFor(() => expect(media.pending).toHaveLength(1));

    await sendTimer(pool.room, runningTimer('focus'));

    await act(async () => {
      media.pending[0].grant();
    });

    await waitFor(() => expect(media.tracks[0].stop).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /^Mic off$/i })).toBeInTheDocument();
    expect(sent(pool.room, 'media:source')).not.toContainEqual(
      expect.objectContaining({ source: 'microphone', enabled: true }),
    );

    window.localStorage.clear();
  });
});
