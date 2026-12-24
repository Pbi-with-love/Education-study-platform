import React from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Goal, RoomSnapshot } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import StudyRoom from '../helpers/room';
import { Toaster } from '../../src/components/ui/sonner';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureJoinResponse,
  fixtureLastSession,
  fixtureLobby,
  fixtureOtherUser,
  fixtureSnapshot,
  fixtureUser,
} from '../helpers/fixtures';

describe('Spec 027: Goals UI', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    toast.dismiss();
    setAccessToken('tok-goals');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-goals-refreshed', user: fixtureUser },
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
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
  });

  async function enterRoom(
    user: ReturnType<typeof userEvent.setup>,
    snapshotOverrides: Partial<RoomSnapshot> = {},
    lurk = false,
  ) {
    render(<StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />);
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    if (lurk) {
      const lurkBox = screen.getByRole('checkbox', { name: /watch silently|lurk/i });
      await user.click(lurkBox);
    }
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin({
        ...fixtureSnapshot,
        isLurker: lurk,
        ...snapshotOverrides,
      });
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();
  }

  it('shows strip inside middle section, Not now hides until session changes, and Set goals opens form with focus', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const middle = screen.getByRole('region', { name: 'Room video and insights' });
    expect(within(middle).getByText('What do you want to get done in this session?')).toBeInTheDocument();

    await user.click(within(middle).getByRole('button', { name: 'Not now' }));
    expect(within(middle).queryByText('What do you want to get done in this session?')).toBeNull();

    // New session in snapshot brings strip back
    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });
    await waitFor(() => {
      expect(fakeSocket.emitted.filter((e) => e.event === 'room:join').length).toBeGreaterThanOrEqual(2);
    });
    await act(async () => {
      fakeSocket.answerJoin({ ...fixtureSnapshot, sessionId: 'session-2', goals: [] });
    });
    expect(within(middle).getByText('What do you want to get done in this session?')).toBeInTheDocument();

    // Set goals opens form and focuses first field
    await user.click(within(middle).getByRole('button', { name: 'Set goals' }));
    const firstInput = await screen.findByLabelText(/Goal 1/i);
    expect(firstInput).toHaveFocus();
  });

  it('sets up to 3 goals, drops empty fields, keeps ids on edit, and cancels without changes', async () => {
    const user = userEvent.setup();
    await enterRoom(user);

    const middle = screen.getByRole('region', { name: 'Room video and insights' });
    await user.click(within(middle).getByRole('button', { name: 'Set goals' }));

    // Submitting empty shows validation error
    await user.click(screen.getByRole('button', { name: /Save goals/i }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fakeSocket.emitted.filter((e) => e.event === 'goal:set')).toHaveLength(0);

    await user.type(screen.getByLabelText(/Goal 1/i), 'Finish BFS');
    await user.click(screen.getByRole('button', { name: /Add goal/i }));
    await user.type(screen.getByLabelText(/Goal 2/i), '   ');
    await user.click(screen.getByRole('button', { name: /Add goal/i }));
    await user.type(screen.getByLabelText(/Goal 3/i), 'Review DP');
    expect(screen.queryByRole('button', { name: /Add goal/i })).toBeNull();

    await user.click(screen.getByRole('button', { name: /Save goals/i }));

    const setEmit = fakeSocket.emitted.find((e) => e.event === 'goal:set');
    expect(setEmit?.args[0]).toEqual({
      roomId: 'room-1',
      goals: [{ text: 'Finish BFS' }, { text: 'Review DP' }],
    });

    const savedGoals: Goal[] = [
      { id: 'g-1', text: 'Finish BFS', done: true },
      { id: 'g-2', text: 'Review DP', done: false },
    ];
    await act(async () => {
      fakeSocket.answerLastAck('goal:set', { ok: true });
      fakeSocket.trigger('goal:updated', {
        roomId: 'room-1',
        userId: fixtureUser.id,
        goals: savedGoals,
      });
    });

    expect(screen.getByText('1 of 2 done')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit goals/i })).toHaveFocus();

    // Edit keeps ids; Cancel changes nothing
    await user.click(screen.getByRole('button', { name: /Edit goals/i }));
    const g1Input = screen.getByLabelText(/Goal 1/i);
    await user.clear(g1Input);
    await user.type(g1Input, 'Unsaved edit');
    await user.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(screen.getByText('Finish BFS')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Edit goals/i }));
    const g1Input2 = screen.getByLabelText(/Goal 1/i);
    await user.clear(g1Input2);
    await user.type(g1Input2, 'Finish BFS + DFS');
    await user.click(screen.getByRole('button', { name: /Save goals/i }));

    const setEmits = fakeSocket.emitted.filter((e) => e.event === 'goal:set');
    expect(setEmits[1]?.args[0]).toEqual({
      roomId: 'room-1',
      goals: [
        { id: 'g-1', text: 'Finish BFS + DFS' },
        { id: 'g-2', text: 'Review DP' },
      ],
    });
  });

  it('checkbox sends wanted value once on double click, is busy until ack, and shows server value', async () => {
    const user = userEvent.setup();
    await enterRoom(user, {
      goals: [
        {
          userId: fixtureUser.id,
          goals: [{ id: 'g-1', text: 'Solve graph problem', done: false }],
        },
      ],
    });

    const checkbox = screen.getByRole('checkbox', { name: /Solve graph problem/i });
    expect(checkbox).not.toBeChecked();

    await user.dblClick(checkbox);
    const toggles = fakeSocket.emitted.filter((e) => e.event === 'goal:toggle');
    expect(toggles).toHaveLength(1);
    expect(toggles[0]?.args[0]).toEqual({ roomId: 'room-1', goalId: 'g-1', done: true });
    expect(checkbox).toBeDisabled();

    await act(async () => {
      fakeSocket.answerLastAck('goal:toggle', { ok: true });
      fakeSocket.trigger('goal:updated', {
        roomId: 'room-1',
        userId: fixtureUser.id,
        goals: [{ id: 'g-1', text: 'Solve graph problem', done: true }],
      });
    });
    expect(checkbox).toBeEnabled();
    expect(checkbox).toBeChecked();
  });

  it('shows other participants goals and Left earlier section with known name or Someone who left', async () => {
    const user = userEvent.setup();
    await enterRoom(user, {
      goals: [
        {
          userId: fixtureOtherUser.id,
          goals: [
            { id: 'g-m1', text: 'Train baseline model', done: true },
            { id: 'g-m2', text: 'Write eval script', done: false },
          ],
        },
        {
          userId: 'user-gone',
          goals: [{ id: 'g-gone', text: 'Read paper', done: true }],
        },
      ],
    });

    expect(screen.getByText('Train baseline model')).toBeInTheDocument();
    expect(screen.getByText('1 of 2 done')).toBeInTheDocument();
    expect(screen.getByText('Left earlier')).toBeInTheDocument();
    expect(screen.getByText('Someone who left')).toBeInTheDocument();
    expect(screen.getByText('Read paper')).toBeInTheDocument();

    // Maya leaves -> her name stays known in Left earlier
    await act(async () => {
      fakeSocket.trigger('participant:left', { roomId: 'room-1', userId: fixtureOtherUser.id });
    });
    const peopleAside = screen.getByText('Participants').closest('aside')!;
    expect(within(peopleAside).getByText('Maya Chen')).toBeInTheDocument();
    expect(within(peopleAside).getByText('Train baseline model')).toBeInTheDocument();
  });

  it('handles GOAL_NOT_FOUND (keeps form open and drops vanished id on retry) and INVALID_STATE', async () => {
    const user = userEvent.setup();
    await enterRoom(user, {
      goals: [
        {
          userId: fixtureUser.id,
          goals: [{ id: 'g-1', text: 'Original goal', done: false }],
        },
      ],
    });

    await user.click(screen.getByRole('button', { name: /Edit goals/i }));
    const input = screen.getByLabelText(/Goal 1/i);
    await user.clear(input);
    await user.type(input, 'Updated goal text');
    await user.click(screen.getByRole('button', { name: /Save goals/i }));

    // Another tab replaced goals so g-1 is gone
    await act(async () => {
      fakeSocket.trigger('goal:updated', {
        roomId: 'room-1',
        userId: fixtureUser.id,
        goals: [{ id: 'g-new-tab', text: 'From other tab', done: false }],
      });
      fakeSocket.answerLastAck('goal:set', {
        ok: false,
        code: 'GOAL_NOT_FOUND',
        message: 'Goal not found.',
      });
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Your goals changed in another tab. Check them and save again.',
    );
    expect(screen.getByLabelText(/Goal 1/i)).toHaveValue('Updated goal text');

    // Next save sends without the vanished id
    await user.click(screen.getByRole('button', { name: /Save goals/i }));
    const emits = fakeSocket.emitted.filter((e) => e.event === 'goal:set');
    expect(emits[1]?.args[0]).toEqual({
      roomId: 'room-1',
      goals: [{ text: 'Updated goal text' }],
    });

    await act(async () => {
      fakeSocket.answerLastAck('goal:set', {
        ok: false,
        code: 'INVALID_STATE',
        message: 'Session ended.',
      });
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This session has ended, so its goals can no longer change.',
    );
  });

  it('viewer sees goals but no strip, form, or checkbox', async () => {
    const user = userEvent.setup();
    await enterRoom(
      user,
      {
        goals: [
          {
            userId: fixtureOtherUser.id,
            goals: [{ id: 'g-m1', text: 'Maya goal', done: false }],
          },
        ],
      },
      true,
    );

    expect(screen.getByText('Maya goal')).toBeInTheDocument();
    expect(screen.queryByText('What do you want to get done in this session?')).toBeNull();
    expect(screen.queryByRole('button', { name: /Set goals|Edit goals/i })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('offline goal save shows only the toast and no form alert', async () => {
    const user = userEvent.setup();
    render(
      <>
        <StudyRoom currentUser={fixtureUser} onRequireLogin={() => {}} />
        <Toaster />
      </>,
    );
    expect(await screen.findByText('DSA - Graph Sprint')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Join room$/i }));
    await waitFor(() => {
      expect(fakeSocket.emitted.some((e) => e.event === 'room:join')).toBe(true);
    });
    await act(async () => {
      fakeSocket.answerJoin(fixtureSnapshot);
    });
    expect(await screen.findByText('Live Chat')).toBeInTheDocument();

    const middle = screen.getByRole('region', { name: 'Room video and insights' });
    await user.click(within(middle).getByRole('button', { name: 'Set goals' }));
    const goalInput = await screen.findByLabelText(/Goal 1/i);
    await user.type(goalInput, 'Offline goal');

    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    await user.click(screen.getByRole('button', { name: /Save goals/i }));
    expect(await screen.findByText(/You are offline/i)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(goalInput).toHaveValue('Offline goal');
  });
});
