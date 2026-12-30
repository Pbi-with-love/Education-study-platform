import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { LiveParticipant, RoomSnapshot } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));
vi.mock('../../src/features/room/media/livekitAdapter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/room/media/livekitAdapter')>();
  const { createFakeLiveKitAdapter } = await import('../helpers/fake-livekit');
  return { ...actual, createLiveKitRoomAdapter: createFakeLiveKitAdapter };
});

import { setAccessToken } from '../../src/lib/http';
import {
  answerJoin,
  emit,
  endTimer,
  enterRoom,
  installAppStub,
  renderAt,
  ROOM_PATH,
  runningTimer,
  sendTimer,
  sent,
} from '../helpers/app';
import { enterThroughPreview } from '../helpers/entry';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const LOCKED = 'Chat opens in the next phase or in a break.';
const BREAK_OPEN = 'Break. Chat is open.';
const LIMIT = '4 cameras are already on. Try again when someone turns theirs off.';

const chatInput = () => screen.queryByPlaceholderText('Send a message...');
const cameraPeople = (count: number): LiveParticipant[] => [
  fixtureSelfLiveParticipant,
  ...Array.from({ length: count }, (_, i) => ({
    ...fixtureOtherLiveParticipant,
    userId: `user-cam-${i}`,
    socketId: `sock-cam-${i}`,
    displayName: `Cam ${i}`,
    isCameraOn: true,
  })),
];

describe('spec 028: the rhythm of the room screen', () => {
  let stub: ReturnType<typeof installAppStub>;
  let media: ReturnType<typeof mockMedia>;
  let user: UserEvent;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
    media = mockMedia();
    user = userEvent.setup();
  });

  afterEach(() => {
    toast.dismiss();
    media.restore();
    window.localStorage.clear();
    setAccessToken(null);
    stub.restore();
  });

  const enter = (snapshot: Partial<RoomSnapshot> = {}) => enterRoom(user, fakeSocket, { snapshot });

  it.each([
    ['PROBLEM', 'Read the problem on your own. Chat opens in the next phase or in a break.'],
    ['DISCUSSION', 'Chat is open. Share ideas and questions.'],
    ['SOLUTION', 'Compare your solutions.'],
    ['SUMMARY', 'Wrap up and tick off your goals.'],
  ] as const)('shows the text of the %s phase', async (phase, text) => {
    await enter({ phase });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('gives the controller four phase buttons', async () => {
    await enter();
    for (const name of ['Problem', 'Discussion', 'Solution', 'Summary']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: 'Summary' }));
    expect(sent(fakeSocket, 'room:phase:set')).toEqual([
      expect.objectContaining({ phase: 'SUMMARY' }),
    ]);
  });

  it('opens the chat as soon as a break starts in Problem, and locks again with the draft kept', async () => {
    await enter({ phase: 'DISCUSSION' });
    await user.type(chatInput()!, 'kept draft');
    await emit(fakeSocket, 'room:phase:changed', { roomId: 'room-1', phase: 'PROBLEM' });
    expect(chatInput()).not.toBeInTheDocument();
    expect(screen.getAllByText(LOCKED).length).toBeGreaterThan(0);

    await sendTimer(fakeSocket, runningTimer('short_break'));
    expect(screen.getByText(BREAK_OPEN)).toBeInTheDocument();
    expect(chatInput()).toHaveValue('kept draft');

    await endTimer(fakeSocket, 'short_break');
    expect(screen.queryByText(BREAK_OPEN)).not.toBeInTheDocument();
    expect(chatInput()).not.toBeInTheDocument();
    await sendTimer(fakeSocket, runningTimer('long_break', { status: 'paused', endsAt: null }));
    expect(chatInput()).toHaveValue('kept draft');
  });

  it.each([
    ['focus', 'Focus'],
    ['short_break', 'Short break'],
    ['long_break', 'Long break'],
  ] as const)('names a %s timer', async (cycleType, name) => {
    await enter({ timer: runningTimer(cycleType) });
    expect(screen.getAllByText(new RegExp(`^${name}(\\s·|$)`)).length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent(/short_break|long_break/);
  });

  it('shows a chill room without phases, never locks the chat, and still runs a timer', async () => {
    await enter({ phase: null });

    expect(screen.getByText('Chill room')).toBeInTheDocument();
    for (const name of ['Problem', 'Discussion', 'Solution', 'Summary']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/Phase:/)).not.toBeInTheDocument();
    expect(chatInput()).toBeInTheDocument();

    await sendTimer(fakeSocket, runningTimer('focus'));
    expect(screen.getByRole('switch', { name: 'Focus Mode' })).toBeChecked();
    await sendTimer(fakeSocket, runningTimer('short_break'));
    expect(screen.getByText(BREAK_OPEN)).toBeInTheDocument();
  });

  it('counts the statuses of the connected others in the room insight', async () => {
    const other = (i: number, status: LiveParticipant['status'], connected = true) => ({
      ...fixtureOtherLiveParticipant,
      userId: `user-s${i}`,
      socketId: `sock-s${i}`,
      status,
      connected,
    });
    await enter({
      participants: [
        { ...fixtureSelfLiveParticipant, status: 'coding' },
        other(1, 'stuck'),
        other(2, 'coding'),
        other(3, 'coding'),
        other(4, 'reading'),
        other(5, 'stuck', false),
      ],
    });

    expect(screen.getByText('1 Need help, 3 Focusing')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Group is');
  });

  it('says in the room insight that nobody else is there', async () => {
    await enter({ participants: [fixtureSelfLiveParticipant] });
    expect(screen.getByText('Nobody else is here yet.')).toBeInTheDocument();
  });

  async function joinCall(participants: LiveParticipant[]) {
    await enter({ participants });
    await user.click(screen.getByRole('button', { name: /^Join video$/i }));
    await waitFor(() =>
      expect(fakeSocket.pendingAcks.some((p) => p.event === 'media:join')).toBe(true),
    );
    await act(async () => {
      fakeSocket.answerAck('media:join', {
        ok: true,
        data: {
          url: 'ws://127.0.0.1:7880',
          token: 'lk-rhythm',
          expiresAt: '2026-12-30T23:59:59.000Z',
          grantId: '11111111-1111-4111-8111-111111111111',
          mediaEpoch: 1,
        },
      });
    });
    await screen.findByRole('button', { name: /Leave call/i });
  }

  it('does not ask for the camera on entry even when four others have cameras on', async () => {
    await enter({ participants: cameraPeople(4) });
    expect(media.getUserMedia).not.toHaveBeenCalled();
  });

  it('turns on the fourth camera via private preview and server media:source confirmation', async () => {
    await joinCall(cameraPeople(3));
    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^Share camera$/i }));
    await waitFor(() =>
      expect(fakeSocket.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      fakeSocket.answerAck('media:source', { ok: true, data: { status: 'active', revision: 1 } });
    });
    await screen.findByRole('button', { name: /^Cam on$/i });
  });

  it('handles server SOURCE_FULL for a fifth camera with Keep listening, and keeps the mic working', async () => {
    await joinCall(cameraPeople(4));
    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^Share camera$/i }));
    await waitFor(() =>
      expect(fakeSocket.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      fakeSocket.answerAck('media:source', {
        ok: false,
        code: 'SOURCE_FULL',
        message: 'No camera slots available.',
      });
    });
    expect(await screen.findByText(/No camera slots available/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Keep listening/i }));

    await user.click(screen.getByRole('button', { name: /^Mic off$/i }));
    await waitFor(() =>
      expect(fakeSocket.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      fakeSocket.answerAck('media:source', { ok: true, data: { status: 'active', revision: 2 } });
    });
    await screen.findByRole('button', { name: /^Mic on$/i });
  });

  it('stops a camera track when server refuses with SOURCE_FULL after preview', async () => {
    await joinCall(cameraPeople(3));
    await user.click(screen.getByRole('button', { name: /^Cam off$/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^Share camera$/i }));
    await waitFor(() =>
      expect(fakeSocket.pendingAcks.some((p) => p.event === 'media:source')).toBe(true),
    );
    await act(async () => {
      fakeSocket.answerAck('media:source', {
        ok: false,
        code: 'SOURCE_FULL',
        message: 'No camera slots available.',
      });
    });
    await waitFor(() => expect(media.tracks[0].stop).toHaveBeenCalled());
    expect(await screen.findByText(/No camera slots available/i)).toBeInTheDocument();
    expect(within(document.body).getByRole('button', { name: /^Cam off$/i })).toBeInTheDocument();
  });
});
