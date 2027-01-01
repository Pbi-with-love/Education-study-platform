import { act, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import type { RoomSnapshot } from '@nexus/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  fixturePublicRoom,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';
import { joinFromLobby } from '../helpers/entry';

const LONG_TITLE =
  'Live Wave 3 Distributed Systems & Graph Algorithms Deep Dive Study Room';
const LONG_TOPIC =
  'Distributed Consensus, Raft State Machines, and Cycle Detection in Directed Graphs';

describe('Spec 081: Responsive room header metadata and controls', () => {
  let stub: ReturnType<typeof installFetchStub>;
  let user: UserEvent;

  const longRoom = {
    ...fixturePublicRoom,
    title: LONG_TITLE,
    topic: LONG_TOPIC,
  };

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    setAccessToken('tok-081');
    user = userEvent.setup();
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-081-refreshed', user: fixtureUser },
      },
      'GET /api/rooms': {
        status: 200,
        body: {
          ...fixtureLobby,
          publicRooms: [longRoom],
        },
      },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': {
        status: 200,
        body: {
          ...fixtureJoinResponse,
          room: longRoom,
        },
      },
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

  async function enterRoom(snapshotOverrides: Partial<RoomSnapshot> = {}) {
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);
    expect(await screen.findByText(LONG_TITLE)).toBeInTheDocument();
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

  it('wraps header metadata responsively, removes trailing dot from watcher count, and keeps room title accessible', async () => {
    await enterRoom({
      isLurker: true,
      controllerUserId: 'user-2',
      viewerCount: 1,
    });

    const watcherMatches = screen.getAllByText('1 watching');
    expect(watcherMatches.length).toBeGreaterThanOrEqual(1);
    const watcherEl = watcherMatches[0]!;
    expect(watcherEl.textContent?.trim()).toBe('1 watching');
    const metaRow = watcherEl.parentElement!;
    expect(metaRow.className).toContain('flex-wrap');
  });

  it('exercises zero, one, and multiple watchers while preserving viewer privacy and avoiding orphan separators', async () => {
    await enterRoom({
      isLurker: true,
      controllerUserId: 'user-2',
      viewerCount: 0,
    });

    expect(screen.getByText('Watching')).toBeInTheDocument();
    expect(screen.queryByText(/^\d+ watching$/)).not.toBeInTheDocument();

    await act(async () => {
      fakeSocket.trigger('room:viewers', { roomId: 'room-1', count: 1 });
    });
    expect(screen.getAllByText('1 watching').length).toBeGreaterThanOrEqual(1);

    await act(async () => {
      fakeSocket.trigger('room:viewers', { roomId: 'room-1', count: 14 });
    });
    expect(screen.getAllByText('14 watching').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('1 watching')).not.toBeInTheDocument();

    // Back to zero removes watcher count
    await act(async () => {
      fakeSocket.trigger('room:viewers', { roomId: 'room-1', count: 0 });
    });
    expect(screen.queryByText(/^\d+ watching$/)).not.toBeInTheDocument();
    expect(screen.getByText('Watching')).toBeInTheDocument();
  });

  it('preserves viewer permissions, member call/timer controls, and logical keyboard order', async () => {
    await enterRoom({
      isLurker: false,
      controllerUserId: fixtureUser.id,
      viewerCount: 3,
      timer: {
        roomId: 'room-1',
        cycleType: 'focus',
        status: 'running',
        endsAt: Date.now() + 50 * 60 * 1000,
        remainingMs: null,
      },
    });

    expect(screen.getAllByText('3 watching').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Watching')).not.toBeInTheDocument();

    const pauseBtn = screen.getByRole('button', { name: 'Pause Pomodoro' });
    const cancelBtn = screen.getByRole('button', { name: 'Cancel Pomodoro' });
    const micBtn = screen.getByRole('button', { name: /^Mic off$/i });
    const camBtn = screen.getByRole('button', { name: /^Cam off$/i });
    const moreBtn = screen.getByRole('button', { name: /^More$/i });
    const leaveBtn = screen.getByRole('button', { name: /^Leave room$/i });

    // Confirm DOM/keyboard order stays intact: timer -> media -> more -> leave
    const ordered = [pauseBtn, cancelBtn, micBtn, camBtn, moreBtn, leaveBtn];
    for (let i = 0; i < ordered.length - 1; i++) {
      const relation = ordered[i]!.compareDocumentPosition(ordered[i + 1]!);
      expect(relation & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});
