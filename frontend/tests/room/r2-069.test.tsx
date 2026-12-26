import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@nexus/contracts';
import Dashboard from '../../src/pages/Dashboard';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub, type RecordedFetchCall } from '../helpers/fetch-stub';
import {
  fixtureOtherUser,
  fixtureSkillTree,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';
import { render } from '../helpers/render';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface PlanItem {
  id: string;
  text: string;
  done: boolean;
}

interface StudyPlan {
  version: number;
  items: PlanItem[];
  currentId: string | null;
}

function makePlan(overrides: Partial<StudyPlan> = {}): StudyPlan {
  return {
    version: 0,
    items: [],
    currentId: null,
    ...overrides,
  };
}

function baseDashboardRoutes() {
  return {
    'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
    'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
    'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
    'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
  };
}

describe('Spec 069: Private study plan on Dashboard', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken('tok-069', fixtureUser.id);
    localStorage.clear();
    sessionStorage.clear();
    stub = installFetchStub({
      ...baseDashboardRoutes(),
      'GET /api/users/study-plan': { status: 200, body: { ok: true, plan: makePlan() } },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('offers a compact visibly private entry without fetching on Dashboard load, keeps empty Dashboard actions usable, and hides entry when unauthenticated', async () => {
    const onFindRoom = vi.fn();
    stub.setRoute('GET', '/api/users/metrics', {
      status: 200,
      body: {
        ok: true,
        weeklyMinutes: [],
        totalMinutes: 0,
        focusMinutes: 0,
        roomsJoined: 0,
        currentStreak: 0,
        messagesSent: 0,
      },
    });

    const { rerender } = render(<Dashboard currentUser={fixtureUser} onFindRoom={onFindRoom} />);

    expect(await screen.findByText(/Nothing measured yet/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /My study plan/i })).toBeInTheDocument();
    expect(screen.getByText(/Private/i)).toBeInTheDocument();

    // No on-mount fetch of study plan
    expect(stub.calls.filter((c) => c.path === '/api/users/study-plan')).toHaveLength(0);

    // Existing Dashboard action stays usable
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Find a room/i }));
    expect(onFindRoom).toHaveBeenCalledTimes(1);

    // Unauthenticated view hides entry and does not fetch
    rerender(<Dashboard currentUser={null} onFindRoom={onFindRoom} />);
    expect(screen.queryByRole('button', { name: /My study plan/i })).not.toBeInTheDocument();
    expect(stub.calls.filter((c) => c.path === '/api/users/study-plan')).toHaveLength(0);
  });

  it('loads on intentional open, supports add, edit, reorder, check/reopen, current selection, stable UUID v4 IDs, save, and cancel without local persistence', async () => {
    const user = userEvent.setup();
    const putCalls: RecordedFetchCall[] = [];
    let serverPlan = makePlan();

    stub.setRoute('GET', '/api/users/study-plan', () => ({
      status: 200,
      body: { ok: true, plan: structuredClone(serverPlan) },
    }));
    stub.setRoute('PUT', '/api/users/study-plan', (req) => {
      putCalls.push(req);
      const body = req.jsonBody as StudyPlan;
      serverPlan = {
        version: body.version + 1,
        items: structuredClone(body.items),
        currentId: body.currentId,
      };
      return { status: 200, body: { ok: true, plan: structuredClone(serverPlan) } };
    });

    const localSetSpy = vi.spyOn(Storage.prototype, 'setItem');

    render(<Dashboard currentUser={fixtureUser} />);

    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText(/No tasks in your study plan yet/i)).toBeInTheDocument();

    // Add two tasks
    const newInput = within(dialog).getByLabelText(/New task/i);
    await user.type(newInput, '  Review Dijkstra shortest paths  ');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));

    await user.type(newInput, 'Implement union-find');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));

    const list = within(dialog).getByRole('list', { name: /Study plan tasks/i });
    const rowsBefore = within(list).getAllByRole('listitem');
    expect(rowsBefore).toHaveLength(2);
    const firstId = rowsBefore[0].getAttribute('data-task-id') ?? '';
    const secondId = rowsBefore[1].getAttribute('data-task-id') ?? '';
    expect(firstId).toMatch(UUID_V4_RE);
    expect(secondId).toMatch(UUID_V4_RE);
    expect(firstId).not.toBe(secondId);

    // Move second task up -> preserves IDs
    await user.click(within(rowsBefore[1]).getByRole('button', { name: /Move .* up/i }));
    const rowsAfterMove = within(list).getAllByRole('listitem');
    expect(rowsAfterMove[0].getAttribute('data-task-id')).toBe(secondId);
    expect(rowsAfterMove[1].getAttribute('data-task-id')).toBe(firstId);
    expect(within(rowsAfterMove[0]).getByRole('button', { name: /Move .* up/i })).toBeDisabled();
    expect(within(rowsAfterMove[1]).getByRole('button', { name: /Move .* down/i })).toBeDisabled();

    // Edit first row text -> preserves ID
    await user.click(within(rowsAfterMove[0]).getByRole('button', { name: /Edit/i }));
    const editInput = within(rowsAfterMove[0]).getByLabelText(/Edit task text/i);
    await user.clear(editInput);
    await user.type(editInput, 'Implement union-find with path compression');
    await user.click(within(rowsAfterMove[0]).getByRole('button', { name: /Apply|Save edit/i }));
    expect(within(rowsAfterMove[0]).getByText('Implement union-find with path compression')).toBeInTheDocument();
    expect(rowsAfterMove[0].getAttribute('data-task-id')).toBe(secondId);

    // Select first row as current
    const currentBtn = within(rowsAfterMove[0]).getByRole('button', { name: /Set .* as current task/i });
    await user.click(currentBtn);
    expect(
      within(rowsAfterMove[0]).getByRole('button', { name: /Clear .* as current task/i }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Save plan -> exact contract shape
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));
    expect(await within(dialog).findByText(/Plan saved/i)).toBeInTheDocument();

    expect(putCalls).toHaveLength(1);
    const savedPayload = putCalls[0].jsonBody as Record<string, unknown>;
    expect(Object.keys(savedPayload).sort()).toEqual(['currentId', 'items', 'version']);
    expect(savedPayload).toEqual({
      version: 0,
      currentId: secondId,
      items: [
        { id: secondId, text: 'Implement union-find with path compression', done: false },
        { id: firstId, text: 'Review Dijkstra shortest paths', done: false },
      ],
    });

    // Completing current item clears currentId
    const checkbox = within(within(list).getAllByRole('listitem')[0]).getByRole('checkbox');
    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(
      within(within(list).getAllByRole('listitem')[0]).getByRole('button', { name: /current task/i }),
    ).toBeDisabled();

    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));
    await waitFor(() => expect(putCalls).toHaveLength(2));
    expect(putCalls[1].jsonBody).toEqual({
      version: 1,
      currentId: null,
      items: [
        { id: secondId, text: 'Implement union-find with path compression', done: true },
        { id: firstId, text: 'Review Dijkstra shortest paths', done: false },
      ],
    });

    // Reopen task, select as current, then remove -> clears currentId
    await user.click(within(within(list).getAllByRole('listitem')[0]).getByRole('checkbox'));
    await user.click(
      within(within(list).getAllByRole('listitem')[0]).getByRole('button', { name: /Set .* as current task/i }),
    );
    await user.click(
      within(within(list).getAllByRole('listitem')[0]).getByRole('button', { name: /Remove/i }),
    );
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));
    await waitFor(() => expect(putCalls).toHaveLength(3));
    expect(putCalls[2].jsonBody).toEqual({
      version: 2,
      currentId: null,
      items: [{ id: firstId, text: 'Review Dijkstra shortest paths', done: false }],
    });

    // Cancel discards unsaved edits without calling PUT
    await user.type(within(dialog).getByLabelText(/New task/i), 'Temporary unconfirmed task');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));
    expect(within(dialog).getByText('Temporary unconfirmed task')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /^Cancel$/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /My study plan/i })).not.toBeInTheDocument();
    });
    expect(putCalls).toHaveLength(3);

    // Reopen -> cancelled draft is gone
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const reopened = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(reopened).findByText('Review Dijkstra shortest paths')).toBeInTheDocument();
    expect(within(reopened).queryByText('Temporary unconfirmed task')).not.toBeInTheDocument();

    // No localStorage/sessionStorage writes
    expect(localSetSpy).not.toHaveBeenCalled();
    localSetSpy.mockRestore();
  });

  it('validates text limits, rejects control characters, and enforces the 30-item maximum state', async () => {
    const user = userEvent.setup();
    const twentyNineItems: PlanItem[] = Array.from({ length: 29 }, (_, idx) => ({
      id: `11111111-1111-4111-8111-${String(idx + 1).padStart(12, '0')}`,
      text: `Existing task ${idx + 1}`,
      done: false,
    }));

    stub.setRoute('GET', '/api/users/study-plan', {
      status: 200,
      body: { ok: true, plan: makePlan({ version: 3, items: twentyNineItems }) },
    });

    render(<Dashboard currentUser={fixtureUser} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText('Existing task 1')).toBeInTheDocument();

    const newInput = within(dialog).getByLabelText(/New task/i);
    const addBtn = within(dialog).getByRole('button', { name: /Add task/i });

    // Empty / whitespace
    await user.type(newInput, '   ');
    await user.click(addBtn);
    expect(newInput).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByText(/required/i)).toBeInTheDocument();

    // Over 160 chars
    fireEvent.change(newInput, { target: { value: 'a'.repeat(161) } });
    await user.click(addBtn);
    expect(newInput).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByText(/160/)).toBeInTheDocument();

    // Control characters
    fireEvent.change(newInput, { target: { value: 'Bad\u0007text' } });
    await user.click(addBtn);
    expect(newInput).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByText(/control character|single line/i)).toBeInTheDocument();

    // Add 30th item -> reaches maximum state
    fireEvent.change(newInput, { target: { value: 'Thirtieth task' } });
    await user.click(addBtn);
    expect(within(dialog).getByText('Thirtieth task')).toBeInTheDocument();
    expect(within(dialog).getByText(/maximum of 30/i)).toBeInTheDocument();
    expect(newInput).toBeDisabled();
    expect(addBtn).toBeDisabled();
  });

  it('shows accessible loading and retry states, disables duplicate writes, preserves drafts on error, and handles 409 conflict with deliberate reload', async () => {
    const user = userEvent.setup();
    let releaseGet!: () => void;
    const getGate = new Promise<void>((resolve) => {
      releaseGet = resolve;
    });

    stub.setRoute(
      'GET',
      '/api/users/study-plan',
      async () => {
        await getGate;
        return {
          status: 500,
          body: { ok: false, code: 'INTERNAL', message: 'Plan service unavailable' },
        };
      },
      {
        status: 200,
        body: {
          ok: true,
          plan: makePlan({
            version: 1,
            items: [
              {
                id: '22222222-2222-4222-8222-222222222222',
                text: 'Initial task',
                done: false,
              },
            ],
          }),
        },
      },
      {
        status: 200,
        body: {
          ok: true,
          plan: makePlan({
            version: 2,
            items: [
              {
                id: '33333333-3333-4333-8333-333333333333',
                text: 'Server newer task',
                done: false,
              },
            ],
          }),
        },
      },
    );

    render(<Dashboard currentUser={fixtureUser} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });

    // Loading state
    expect(within(dialog).getByRole('status')).toHaveTextContent(/Loading/i);

    // Retry state
    await act(async () => {
      releaseGet();
    });
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Try again/i }));
    expect(await within(dialog).findByText('Initial task')).toBeInTheDocument();

    // Add draft item
    await user.type(within(dialog).getByLabelText(/New task/i), 'My unsaved draft task');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));

    // Duplicate write prevention + 500 preserves draft
    let releasePut!: () => void;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });
    let putCount = 0;
    stub.setRoute(
      'PUT',
      '/api/users/study-plan',
      async () => {
        putCount += 1;
        await putGate;
        return {
          status: 500,
          body: { ok: false, code: 'INTERNAL', message: 'Save failed' },
        };
      },
      {
        status: 409,
        body: {
          ok: false,
          code: 'INVALID_STATE',
          message: 'Your study plan changed on another device. Reload to see the latest version.',
        },
      },
    );

    const saveBtn = within(dialog).getByRole('button', { name: /Save plan/i });
    await user.click(saveBtn);
    await waitFor(() => expect(saveBtn).toBeDisabled());
    await user.click(saveBtn);
    expect(putCount).toBe(1);

    await act(async () => {
      releasePut();
    });

    // Draft retained on 500
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(within(dialog).getByText('My unsaved draft task')).toBeInTheDocument();

    // Next save hits 409 conflict -> draft retained, discard warning + deliberate reload
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/discard/i);
    expect(within(dialog).getByText('My unsaved draft task')).toBeInTheDocument();

    // Deliberate reload replaces draft with server v2
    await user.click(within(dialog).getByRole('button', { name: /Reload latest plan/i }));
    expect(await within(dialog).findByText('Server newer task')).toBeInTheDocument();
    expect(within(dialog).queryByText('My unsaved draft task')).not.toBeInTheDocument();
  });

  it('scopes cache by account and prevents late loads from leaking across account switches', async () => {
    const user = userEvent.setup();
    let releaseUserAGet!: () => void;
    const userAGetGate = new Promise<void>((resolve) => {
      releaseUserAGet = resolve;
    });

    const userAPlan = makePlan({
      version: 1,
      items: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          text: 'Account A secret task',
          done: false,
        },
      ],
    });
    const userBPlan = makePlan({
      version: 4,
      items: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          text: 'Account B private task',
          done: false,
        },
      ],
    });

    stub.setRoute('GET', '/api/users/study-plan', async (req) => {
      if (req.headers.authorization === 'Bearer tok-a') {
        await userAGetGate;
        return { status: 200, body: { ok: true, plan: userAPlan } };
      }
      return { status: 200, body: { ok: true, plan: userBPlan } };
    });

    setAccessToken('tok-a', fixtureUser.id);
    const { rerender } = render(<Dashboard currentUser={fixtureUser} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    expect(await screen.findByRole('dialog', { name: /My study plan/i })).toBeInTheDocument();

    // Switch account while Account A's GET is still in flight
    const userB: AuthUser = fixtureOtherUser;
    setAccessToken('tok-b', userB.id);
    rerender(<Dashboard currentUser={userB} />);

    // Now Account A's late response resolves
    await act(async () => {
      releaseUserAGet();
    });

    // Open plan as Account B -> must see Account B's plan, never Account A's
    if (!screen.queryByRole('dialog', { name: /My study plan/i })) {
      await user.click(screen.getByRole('button', { name: /My study plan/i }));
    }
    const dialogB = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialogB).findByText('Account B private task')).toBeInTheDocument();
    expect(within(dialogB).queryByText('Account A secret task')).not.toBeInTheDocument();
  });
});
