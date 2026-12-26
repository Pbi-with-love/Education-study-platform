import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Goal, GoalInput, RoomSnapshot } from '@nexus/contracts';
import { createFakeSocket } from '../helpers/fake-socket';
import { render } from '../helpers/render';

const fakeSocket = createFakeSocket();

vi.mock('socket.io-client', () => ({
  io: () => fakeSocket,
}));

import StudyRoom from '../helpers/room';
import { GoalForm } from '../../src/features/room/components/goals/GoalForm';
import type { CommandResult } from '../../src/features/room/state/RoomProvider';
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

describe('Spec 064: Goal plan ordering', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    fakeSocket.reset();
    setAccessToken('tok-064');
    stub = installFetchStub({
      'POST /api/auth/refresh': {
        status: 200,
        body: { ok: true, accessToken: 'tok-064-refreshed', user: fixtureUser },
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
    stub.restore();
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

  it('provides named up/down controls, disables impossible moves, preserves focus on the moved item, and keeps the 3-goal limit', async () => {
    const user = userEvent.setup();
    const initialGoals: Goal[] = [
      { id: 'g-1', text: 'Draft outline', done: false },
      { id: 'g-2', text: 'Write tests', done: false },
    ];

    render(
      <GoalForm
        initialGoals={initialGoals}
        onSave={async () => ({ ok: true })}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: /Move goal 1 up/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Move goal 1 down/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Move goal 2 up/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Move goal 2 down/i })).toBeDisabled();

    // Add a 3rd goal and confirm the 3-goal limit remains enforced
    await user.click(screen.getByRole('button', { name: /Add goal/i }));
    await user.type(screen.getByLabelText(/Goal 3/i), 'Polish docs');
    expect(screen.queryByRole('button', { name: /Add goal/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Move goal 3 up/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Move goal 3 down/i })).toBeDisabled();

    // Keyboard move: Goal 3 -> Goal 2 keeps focus on Move goal 2 up
    const move3Up = screen.getByRole('button', { name: /Move goal 3 up/i });
    move3Up.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText(/Goal 1/i)).toHaveValue('Draft outline');
    expect(screen.getByLabelText(/Goal 2/i)).toHaveValue('Polish docs');
    expect(screen.getByLabelText(/Goal 3/i)).toHaveValue('Write tests');
    expect(screen.getByRole('button', { name: /Move goal 2 up/i })).toHaveFocus();

    // Keyboard move: Goal 2 -> Goal 1 hits top boundary; focus stays on moved item (enabled control)
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText(/Goal 1/i)).toHaveValue('Polish docs');
    expect(screen.getByLabelText(/Goal 2/i)).toHaveValue('Draft outline');
    expect(screen.getByLabelText(/Goal 3/i)).toHaveValue('Write tests');
    expect(screen.getByRole('button', { name: /Move goal 1 up/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Move goal 1 down/i })).toHaveFocus();

    // Keyboard move down: Goal 1 -> Goal 2 keeps focus on Move goal 2 down
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText(/Goal 1/i)).toHaveValue('Draft outline');
    expect(screen.getByLabelText(/Goal 2/i)).toHaveValue('Polish docs');
    expect(screen.getByRole('button', { name: /Move goal 2 down/i })).toHaveFocus();
  });

  it('disables both move controls when there is only one draft goal', () => {
    render(
      <GoalForm
        initialGoals={[{ id: 'g-1', text: 'Only goal', done: false }]}
        onSave={async () => ({ ok: true })}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole('button', { name: /Move goal 1 up/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Move goal 1 down/i })).toBeDisabled();
  });

  it('maintains stable identity, edited text, unsaved additions, existing IDs and completion through moves; submits only on Save; Cancel leaves original untouched', async () => {
    const user = userEvent.setup();
    const initialGoals: Goal[] = [
      { id: 'g-1', text: 'Finish BFS', done: true },
      { id: 'g-2', text: 'Review DP', done: false },
    ];
    await enterRoom(user, {
      goals: [{ userId: fixtureUser.id, goals: initialGoals }],
    });

    await user.click(screen.getByRole('button', { name: /Edit goals/i }));

    // Edit Goal 2, add unsaved Goal 3, and reorder
    const g2Input = screen.getByLabelText(/Goal 2/i);
    await user.clear(g2Input);
    await user.type(g2Input, 'Review DP + memo');
    await user.click(screen.getByRole('button', { name: /Add goal/i }));
    await user.type(screen.getByLabelText(/Goal 3/i), 'Practice trees');
    await user.click(screen.getByRole('button', { name: /Move goal 3 up/i }));

    // Reordering must not submit before Save
    expect(fakeSocket.emitted.filter((e) => e.event === 'goal:set')).toHaveLength(0);

    // Cancel leaves original goals untouched
    await user.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(fakeSocket.emitted.filter((e) => e.event === 'goal:set')).toHaveLength(0);
    const listItemsBefore = screen.getAllByRole('checkbox');
    expect(listItemsBefore).toHaveLength(2);
    expect(listItemsBefore[0]).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Finish BFS/i })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Review DP/i })).not.toBeChecked();

    // Re-open, repeat edits + unsaved addition + moves, check stable DOM identity
    await user.click(screen.getByRole('button', { name: /Edit goals/i }));
    const editG2 = screen.getByLabelText(/Goal 2/i);
    await user.clear(editG2);
    await user.type(editG2, 'Review DP + memo');
    await user.click(screen.getByRole('button', { name: /Add goal/i }));
    const unsavedInput = screen.getByLabelText(/Goal 3/i);
    await user.type(unsavedInput, 'Practice trees');

    // Move unsaved Goal 3 up to Goal 1
    await user.click(screen.getByRole('button', { name: /Move goal 3 up/i }));
    await user.click(screen.getByRole('button', { name: /Move goal 2 up/i }));
    // Move completed "Finish BFS" (now Goal 2) down to Goal 3
    await user.click(screen.getByRole('button', { name: /Move goal 2 down/i }));

    expect(screen.getByLabelText(/Goal 1/i)).toBe(unsavedInput);
    expect(screen.getByLabelText(/Goal 1/i)).toHaveValue('Practice trees');
    expect(screen.getByLabelText(/Goal 2/i)).toHaveValue('Review DP + memo');
    expect(screen.getByLabelText(/Goal 3/i)).toHaveValue('Finish BFS');
    expect(fakeSocket.emitted.filter((e) => e.event === 'goal:set')).toHaveLength(0);

    // Save submits exact visible order with preserved IDs
    await user.click(screen.getByRole('button', { name: /Save goals/i }));
    const setEmits = fakeSocket.emitted.filter((e) => e.event === 'goal:set');
    expect(setEmits).toHaveLength(1);
    expect(setEmits[0]?.args[0]).toEqual({
      roomId: 'room-1',
      goals: [
        { text: 'Practice trees' },
        { id: 'g-2', text: 'Review DP + memo' },
        { id: 'g-1', text: 'Finish BFS' },
      ],
    });

    const serverConfirmed: Goal[] = [
      { id: 'g-3', text: 'Practice trees', done: false },
      { id: 'g-2', text: 'Review DP + memo', done: false },
      { id: 'g-1', text: 'Finish BFS', done: true },
    ];
    await act(async () => {
      fakeSocket.answerLastAck('goal:set', { ok: true });
      fakeSocket.trigger('goal:updated', {
        roomId: 'room-1',
        userId: fixtureUser.id,
        goals: serverConfirmed,
      });
    });

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(3);
    expect(checkboxes[0]?.closest('label')).toHaveTextContent('Practice trees');
    expect(checkboxes[0]).not.toBeChecked();
    expect(checkboxes[1]?.closest('label')).toHaveTextContent('Review DP + memo');
    expect(checkboxes[1]).not.toBeChecked();
    expect(checkboxes[2]?.closest('label')).toHaveTextContent('Finish BFS');
    expect(checkboxes[2]).toBeChecked();
    expect(screen.getByText('1 of 3 done')).toBeInTheDocument();
  });

  it('explains that saved session goals are shared and handles saving, errors, retry, and double-submit prevention without losing order', async () => {
    const user = userEvent.setup();
    let resolveSave: ((result: CommandResult) => void) | null = null;
    const onSave = vi.fn(
      (_goals: GoalInput[]) =>
        new Promise<CommandResult>((resolve) => {
          resolveSave = resolve;
        }),
    );

    render(
      <GoalForm
        initialGoals={[
          { id: 'g-1', text: 'First goal', done: false },
          { id: 'g-2', text: 'Second goal', done: false },
        ]}
        onSave={onSave}
        onCancel={() => {}}
      />,
    );

    // Explains that saved session goals are shared
    expect(
      screen.getByText(/saved.*goals.*(?:shared|visible).*(?:session|room)/i),
    ).toBeInTheDocument();

    // Reorder before saving
    await user.click(screen.getByRole('button', { name: /Move goal 2 up/i }));
    expect(screen.getByLabelText(/Goal 1/i)).toHaveValue('Second goal');
    expect(screen.getByLabelText(/Goal 2/i)).toHaveValue('First goal');

    // Rapid double submit must invoke onSave only once
    const form = screen.getByLabelText(/Goal 1/i).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith([
      { id: 'g-2', text: 'Second goal' },
      { id: 'g-1', text: 'First goal' },
    ]);

    // Controls disabled while saving
    expect(screen.getByRole('button', { name: /Saving|Save goals/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Cancel/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Move goal 1 down/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Move goal 2 up/i })).toBeDisabled();

    // Error keeps reordered draft intact
    await act(async () => {
      resolveSave?.({ ok: false, code: 'INTERNAL', message: 'Could not save goals.' });
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Could not save goals.');
    expect(screen.getByLabelText(/Goal 1/i)).toHaveValue('Second goal');
    expect(screen.getByLabelText(/Goal 2/i)).toHaveValue('First goal');

    // Retry submits exact same reordered payload
    await user.click(screen.getByRole('button', { name: /Save goals/i }));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave).toHaveBeenLastCalledWith([
      { id: 'g-2', text: 'Second goal' },
      { id: 'g-1', text: 'First goal' },
    ]);

    await act(async () => {
      resolveSave?.({ ok: true });
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
