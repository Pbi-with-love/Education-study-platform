import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { LiveParticipant } from '@nexus/contracts';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { setAccessToken } from '../../src/lib/http';
import {
  dropAndReturn,
  emit,
  endTimer,
  enterRoom,
  installAppStub,
  runningTimer,
  sent,
} from '../helpers/app';
import { fixtureOtherLiveParticipant, fixtureSelfLiveParticipant } from '../helpers/fixtures';
import { mockMedia } from '../helpers/media';

const OTHER_TAB_LINE = 'Sound, mic and camera work in your other tab.';
const ANOTHER_SESSION = 'The last session ended while you were away. You are in a new one.';

const region = () => screen.getByRole('status');
const videos = () =>
  [...document.querySelectorAll<HTMLVideoElement>('[data-slot="video-tile"] video')];
const me = (overrides: Partial<LiveParticipant> = {}): LiveParticipant => ({
  ...fixtureSelfLiveParticipant,
  ...overrides,
});
const times = (text: string) => region().textContent!.split(text).length - 1;

describe('spec 028: tabs, viewers and the live region', () => {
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
    setAccessToken(null);
    stub.restore();
  });

  const myTab = (socketId: string) =>
    emit(fakeSocket, 'participant:updated', { roomId: 'room-1', participant: me({ socketId }) });

  async function bothOn() {
    await user.click(screen.getByRole('button', { name: /^Unmute microphone/i }));
    await user.click(await screen.findByRole('button', { name: /^Turn camera on/i }));
    await screen.findByRole('button', { name: /^Turn camera off/i });
    fakeSocket.emitted.length = 0;
  }

  it('in the older tab stops mic and camera, mutes the others and says why', async () => {
    await enterRoom(user, fakeSocket);
    await bothOn();

    await myTab('sock-newer-tab');

    expect(screen.getByText(OTHER_TAB_LINE)).toBeInTheDocument();
    const mic = screen.getByRole('button', { name: /microphone/i });
    const camera = screen.getByRole('button', { name: /camera/i });
    for (const button of [mic, camera]) {
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(OTHER_TAB_LINE);
    }
    expect(videos().length).toBeGreaterThan(0);
    expect(videos().every((v) => v.muted)).toBe(true);
    expect(media.tracks.every((t) => t.stop.mock.calls.length > 0)).toBe(true);
    expect(sent(fakeSocket, 'participant:media')).toEqual([
      expect.objectContaining({ isMicOn: false, isCameraOn: false }),
    ]);
  });

  it('plays sound and enables the buttons again when it is the newest, with mic and camera still off', async () => {
    await enterRoom(user, fakeSocket);
    await bothOn();
    await myTab('sock-newer-tab');

    await myTab('fake-socket-id');

    expect(screen.queryByText(OTHER_TAB_LINE)).not.toBeInTheDocument();
    const mic = screen.getByRole('button', { name: /^Unmute microphone/i });
    expect(mic).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Turn camera on/i })).toBeEnabled();
    expect(videos().some((v) => !v.muted)).toBe(true);
  });

  it('never treats a viewer as an older tab', async () => {
    await enterRoom(user, fakeSocket, {
      silent: true,
      snapshot: { participants: [fixtureOtherLiveParticipant] },
    });

    expect(screen.queryByText(OTHER_TAB_LINE)).not.toBeInTheDocument();
    expect(videos().every((v) => !v.muted)).toBe(true);
  });

  it('gives a viewer no participant controls', async () => {
    await enterRoom(user, fakeSocket, { silent: true, snapshot: { timer: runningTimer('focus') } });

    expect(screen.getByText('Watching')).toBeInTheDocument();
    for (const name of [/microphone/i, /camera/i, /^Close$/i, /Pomodoro/i, /^(Problem|Discussion|Solution|Summary)$/]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByPlaceholderText('Send a message...')).not.toBeInTheDocument();
  });

  it('counts the viewers without saying who, and shows nothing at zero', async () => {
    await enterRoom(user, fakeSocket);
    expect(screen.queryByText(/watching/i)).not.toBeInTheDocument();

    await emit(fakeSocket, 'room:viewers', { roomId: 'room-1', count: 1 });
    expect(screen.getByText(/1 person is watching/)).toBeInTheDocument();
    await emit(fakeSocket, 'room:viewers', { roomId: 'room-1', count: 3 });
    expect(screen.getByText(/3 people are watching/)).toBeInTheDocument();
    await emit(fakeSocket, 'room:viewers', { roomId: 'room-1', count: 0 });
    expect(screen.queryByText(/watching/i)).not.toBeInTheDocument();
  });

  it('shows the count from the snapshot', async () => {
    await enterRoom(user, fakeSocket, { snapshot: { viewerCount: 2 } });
    expect(screen.getByText(/2 people are watching/)).toBeInTheDocument();
  });

  it('shows no status sentence in my own tile', async () => {
    await enterRoom(user, fakeSocket);

    const tiles = [...document.querySelectorAll<HTMLElement>('[data-slot="video-tile"]')];
    for (const tile of tiles) {
      expect(tile).not.toHaveTextContent(/You are in the room|Connected live|Voice, camera/);
    }
  });

  it('has one polite region that reads entry, joins and phase changes once each', async () => {
    await enterRoom(user, fakeSocket);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(times('You are in the room.')).toBe(1);

    const sam = { ...fixtureOtherLiveParticipant, userId: 'user-3', socketId: 'sock-sam', displayName: 'Sam Lee' };
    await emit(fakeSocket, 'participant:joined', { roomId: 'room-1', participant: sam });
    await emit(fakeSocket, 'participant:joined', { roomId: 'room-1', participant: sam });
    expect(times('Sam Lee')).toBe(1);

    await emit(fakeSocket, 'room:phase:changed', { roomId: 'room-1', phase: 'SOLUTION' });
    await emit(fakeSocket, 'room:phase:changed', { roomId: 'room-1', phase: 'SOLUTION' });
    expect(times('Solution. Compare your solutions.')).toBe(1);
  });

  it('reads two changes that come in one moment', async () => {
    await enterRoom(user, fakeSocket, { snapshot: { timer: runningTimer('short_break') } });

    await act(async () => {
      fakeSocket.trigger('pomodoro:ended', { roomId: 'room-1', cycleType: 'short_break' });
      fakeSocket.trigger('room:phase:changed', { roomId: 'room-1', phase: 'SUMMARY' });
    });

    expect(times('Short break is over.')).toBe(1);
    expect(times('Summary. Wrap up and tick off your goals.')).toBe(1);
  });

  it.each([
    ['short_break', 'Short break'],
    ['long_break', 'Long break'],
  ] as const)('announces the end of a %s by name, never by its raw type', async (cycleType, name) => {
    await enterRoom(user, fakeSocket, { snapshot: { timer: runningTimer(cycleType) } });

    await endTimer(fakeSocket, cycleType);

    expect(times(`${name} is over.`)).toBe(1);
    expect(document.body).not.toHaveTextContent(cycleType);
  });

  it('says "You are back in the room." after a drop in the same session, without a toast', async () => {
    await enterRoom(user, fakeSocket);

    await dropAndReturn(fakeSocket);

    await waitFor(() => expect(times('You are back in the room.')).toBe(1));
    expect(screen.queryByText(ANOTHER_SESSION)).not.toBeInTheDocument();
  });

  it('after a drop into a new session shows one toast that the region does not read', async () => {
    await enterRoom(user, fakeSocket, { snapshot: { timer: runningTimer('focus') } });

    await dropAndReturn(fakeSocket, { sessionId: 'session-2', timer: runningTimer('focus') });

    expect(await screen.findByText(ANOTHER_SESSION)).toBeInTheDocument();
    expect(screen.getAllByText(ANOTHER_SESSION)).toHaveLength(1);
    expect(within(region()).queryByText(ANOTHER_SESSION)).not.toBeInTheDocument();
    expect(region()).not.toHaveTextContent('The last session ended');
  });
});
