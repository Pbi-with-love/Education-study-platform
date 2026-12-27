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

  it('wraps header metadata responsively, removes trailing dot from watcher count, and keeps full topic accessible', async () => {
    await enterRoom({
      isLurker: true,
      controllerUserId: 'user-2',
      viewerCount: 1,
    });

    const watcherEl = screen.getByText('1 person is watching');
    expect(watcherEl).toBeInTheDocument();
    // Watcher count must not embed a trailing middle dot that becomes an orphan when wrapped on mobile
    expect(watcherEl.textContent?.trim()).toBe('1 person is watching');
    expect(watcherEl.className).toContain('min-w-0');

    const metaRow = watcherEl.parentElement!;
    expect(metaRow.className).toContain('flex-wrap');
    expect(metaRow.className).toContain('lg:flex-nowrap');

    // Desktop-only separator must be hidden on mobile and aria-hidden
    const sep = metaRow.querySelector('[aria-hidden="true"]:not(svg)');
    if (sep) {
      expect(sep.className).toContain('hidden');
      expect(sep.className).toContain('lg:inline');
    }

    // Topic keeps full text in DOM and exposes full value via title attribute
    const topicEl = screen.getByText(LONG_TOPIC);
    expect(topicEl).toBeInTheDocument();
    expect(topicEl).toHaveAttribute('title', LONG_TOPIC);
    expect(topicEl.className).toContain('min-w-0');
  });

  it('exercises zero, one, and multiple watchers while preserving viewer privacy and avoiding orphan separators', async () => {
    await enterRoom({
      isLurker: true,
      controllerUserId: 'user-2',
      viewerCount: 0,
    });

    expect(screen.getByText('Watching')).toBeInTheDocument();
    expect(screen.queryByText(/is watching|are watching/i)).not.toBeInTheDocument();
    const topicEl = screen.getByText(LONG_TOPIC);
    expect(topicEl).toHaveAttribute('title', LONG_TOPIC);
    expect(topicEl.parentElement?.textContent).not.toContain('·');

    await act(async () => {
      fakeSocket.trigger('room:viewers', { roomId: 'room-1', count: 1 });
    });
    const oneWatcher = screen.getByText('1 person is watching');
    expect(oneWatcher.textContent?.trim()).toBe('1 person is watching');

    await act(async () => {
      fakeSocket.trigger('room:viewers', { roomId: 'room-1', count: 14 });
    });
    const manyWatchers = screen.getByText('14 people are watching');
    expect(manyWatchers.textContent?.trim()).toBe('14 people are watching');
    expect(screen.queryByText('1 person is watching')).not.toBeInTheDocument();

    // Back to zero removes watcher count and any separator
    await act(async () => {
      fakeSocket.trigger('room:viewers', { roomId: 'room-1', count: 0 });
    });
    expect(screen.queryByText(/is watching|are watching/i)).not.toBeInTheDocument();
    expect(topicEl.parentElement?.textContent).not.toContain('·');
    expect(screen.getByText('Watching')).toBeInTheDocument();
  });

  it('preserves viewer permissions, member call/timer controls, and logical header keyboard order', async () => {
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

    expect(screen.getByText('3 people are watching')).toBeInTheDocument();
    expect(screen.getByText(LONG_TOPIC)).toHaveAttribute('title', LONG_TOPIC);
    expect(screen.queryByText('Watching')).not.toBeInTheDocument();

    const pauseBtn = screen.getByRole('button', { name: 'Pause Pomodoro' });
    const cancelBtn = screen.getByRole('button', { name: 'Cancel Pomodoro' });
    const micBtn = screen.getByRole('button', { name: /microphone/i });
    const camBtn = screen.getByRole('button', { name: /camera/i });
    const closeBtn = screen.getByRole('button', { name: /^Close$/i });
    const leaveBtn = screen.getByRole('button', { name: /^Leave$/i });

    // Confirm DOM/keyboard order stays intact: timer -> media -> close -> leave
    const ordered = [pauseBtn, cancelBtn, micBtn, camBtn, closeBtn, leaveBtn];
    for (let i = 0; i < ordered.length - 1; i++) {
      const relation = ordered[i]!.compareDocumentPosition(ordered[i + 1]!);
      expect(relation & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});
