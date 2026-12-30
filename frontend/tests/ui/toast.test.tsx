import React from 'react';
import { act, fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';

const pool = createFakeSocketPool();

vi.mock('socket.io-client', () => ({
  io: () => pool.io(),
}));

import { AppProviders } from '../../src/app/providers';
import { LiveProvider } from '../../src/features/live';
import StudyRoom from '../helpers/room';
import { PREVIEW_MARKER } from '../helpers/entry';
import { setAccessToken } from '../../src/lib/http';

describe('UI Achievement Toast via Sonner (Spec 021)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    pool.reset();
    setAccessToken('study-tok');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
      'POST /api/rooms/room-1/join': {
        status: 200,
        body: fixtureJoinResponse,
      },
      'POST /api/rooms/room-1/leave': {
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

  it('shows the unlocked achievement card via sonner and dismisses it after 6 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    rtlRender(
      <AppProviders>
        <LiveProvider currentUser={fixtureUser} held={false}>
          <StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} isActive={true} />
        </LiveProvider>
      </AppProviders>,
    );

    await screen.findByText('DSA - Graph Sprint');
    fireEvent.click(screen.getByRole('button', { name: /^Join room$/i }));
    await screen.findByText(PREVIEW_MARKER);
    fireEvent.click(screen.getByRole('button', { name: /^Join room$/i }));
    await waitFor(() => {
      expect(pool.room.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      pool.live.trigger('achievement:unlocked', {
        code: 'FIRST_ROOM',
        name: 'First Room',
        description: 'Joined your first study room.',
        rarity: 'common',
      });
    });

    expect(await screen.findByText('Achievement unlocked')).toBeInTheDocument();
    expect(screen.getByText('First Room')).toBeInTheDocument();
    expect(screen.getByText('Joined your first study room.')).toBeInTheDocument();
    // Sonner renders a toaster region; card itself has no duplicate role="status"
    expect(document.querySelector('[data-sonner-toaster]')).toBeInTheDocument();

    // Advance past 6 seconds (+ sonner exit animation)
    await act(async () => {
      vi.advanceTimersByTime(6500);
    });

    await waitFor(() => {
      expect(screen.queryByText('First Room')).not.toBeInTheDocument();
    });
  });

  it('shows two achievement unlocks in a row at the same time', async () => {
    rtlRender(
      <AppProviders>
        <LiveProvider currentUser={fixtureUser} held={false}>
          <StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} isActive={true} />
        </LiveProvider>
      </AppProviders>,
    );

    await screen.findByText('DSA - Graph Sprint');
    fireEvent.click(screen.getByRole('button', { name: /^Join room$/i }));
    await screen.findByText(PREVIEW_MARKER);
    fireEvent.click(screen.getByRole('button', { name: /^Join room$/i }));
    await waitFor(() => {
      expect(pool.room.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      pool.room.answerJoin(fixtureSnapshot);
      pool.live.trigger('achievement:unlocked', {
        code: 'FIRST_ROOM',
        name: 'First Room',
        description: 'Joined your first study room.',
        rarity: 'common',
      });
    });

    expect(await screen.findByText('First Room')).toBeInTheDocument();

    // Leave and rejoin with a second achievement unlock
    fireEvent.click(screen.getByRole('button', { name: /^Leave room$/i }));
    await screen.findByText('Create a new room');

    fireEvent.click(screen.getByRole('button', { name: /^Join room$/i }));
    await screen.findByText(PREVIEW_MARKER);
    fireEvent.click(screen.getByRole('button', { name: /^Join room$/i }));
    await waitFor(() => {
      expect(pool.room.emitted.filter((e) => e.event === 'room:join').length).toBeGreaterThanOrEqual(2);
    });
    await act(async () => {
      pool.live.trigger('achievement:unlocked', {
        code: 'FOCUS_MASTER',
        name: 'Focus Master',
        description: 'Completed a second focus entry.',
        rarity: 'rare',
      });
    });

    expect(await screen.findByText('Focus Master')).toBeInTheDocument();
    expect(screen.getByText('First Room')).toBeInTheDocument();
  });
});
