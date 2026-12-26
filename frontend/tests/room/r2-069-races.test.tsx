import React, { type ReactElement } from 'react';
import { act, fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Dashboard from '../../src/pages/Dashboard';
import { validatePlanItemText } from '../../src/features/study-plan/state/planDraft';
import { setAccessToken } from '../../src/lib/http';
import { createQueryClient } from '../../src/lib/queryClient';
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

function renderWithClient(ui: ReactElement, queryClient = createQueryClient()) {
  const result = rtlRender(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
  );
  return {
    ...result,
    queryClient,
    rerenderWithClient: (nextUi: ReactElement) =>
      result.rerender(
        <QueryClientProvider client={queryClient}>{nextUi}</QueryClientProvider>,
      ),
  };
}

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

describe('Spec 069 regressions: races, offline account switch, conflict reload, and Cc/Zl/Zp validation', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    onlineManager.setOnline(true);
    setAccessToken('tok-a', fixtureUser.id);
    stub = installFetchStub({
      ...baseDashboardRoutes(),
      'GET /api/users/study-plan': { status: 200, body: { ok: true, plan: makePlan() } },
    });
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    setAccessToken(null);
    stub.restore();
  });

  it('rejects offline-queued writes before HTTP after a direct account switch with zero wrong-owner requests', async () => {
    const user = userEvent.setup();
    const putCalls: RecordedFetchCall[] = [];

    const userAPlan = makePlan({
      version: 1,
      items: [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          text: 'Account A baseline task',
          done: false,
        },
      ],
    });
    const userBPlan = makePlan({
      version: 5,
      items: [
        {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          text: 'Account B untouched task',
          done: false,
        },
      ],
    });

    stub.setRoute('GET', '/api/users/study-plan', (req) => {
      if (req.headers.authorization === 'Bearer tok-a') {
        return { status: 200, body: { ok: true, plan: structuredClone(userAPlan) } };
      }
      return { status: 200, body: { ok: true, plan: structuredClone(userBPlan) } };
    });
    stub.setRoute('PUT', '/api/users/study-plan', (req) => {
      putCalls.push(req);
      return { status: 200, body: { ok: true, plan: req.jsonBody } };
    });

    const { rerenderWithClient } = renderWithClient(<Dashboard currentUser={fixtureUser} />);

    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText('Account A baseline task')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/New task/i), 'Account A offline draft');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));

    // Go offline so TanStack Query queues/pauses the mutation, then submit Save
    await act(async () => {
      onlineManager.setOnline(false);
    });
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));

    // Direct account switch to Account B while still offline
    setAccessToken('tok-b', fixtureOtherUser.id);
    rerenderWithClient(<Dashboard currentUser={fixtureOtherUser} />);

    // Come back online: queued mutation for Account A must NOT send HTTP with Account B credentials
    await act(async () => {
      onlineManager.setOnline(true);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(putCalls).toHaveLength(0);

    // Account B opens plan and sees only Account B data
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialogB = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialogB).findByText('Account B untouched task')).toBeInTheDocument();
    expect(within(dialogB).queryByText('Account A offline draft')).not.toBeInTheDocument();
    expect(putCalls).toHaveLength(0);
  });

  it('cancels older GETs before publishing saves and rejects regressing versions from late GETs', async () => {
    const user = userEvent.setup();
    const queryClient = createQueryClient();

    let releaseLateGet!: () => void;
    const lateGetGate = new Promise<void>((resolve) => {
      releaseLateGet = resolve;
    });
    let getCount = 0;

    const v1Plan = makePlan({
      version: 1,
      items: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          text: 'Original v1 task',
          done: false,
        },
      ],
    });

    stub.setRoute('GET', '/api/users/study-plan', async () => {
      getCount += 1;
      if (getCount === 1) {
        return { status: 200, body: { ok: true, plan: structuredClone(v1Plan) } };
      }
      // Second GET is slow and returns a stale v1 snapshot after PUT has already committed v2
      await lateGetGate;
      return { status: 200, body: { ok: true, plan: structuredClone(v1Plan) } };
    });

    stub.setRoute('PUT', '/api/users/study-plan', (req) => {
      const body = req.jsonBody as StudyPlan;
      return {
        status: 200,
        body: {
          ok: true,
          plan: {
            version: body.version + 1,
            items: structuredClone(body.items),
            currentId: body.currentId,
          },
        },
      };
    });

    renderWithClient(<Dashboard currentUser={fixtureUser} />, queryClient);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText('Original v1 task')).toBeInTheDocument();

    // Start an older background refetch (returns stale v1 when released)
    void queryClient.refetchQueries({ queryKey: ['me', 'study-plan', fixtureUser.id] });
    await waitFor(() => expect(getCount).toBe(2));

    // User adds a new task and saves -> PUT succeeds with v2
    await user.type(within(dialog).getByLabelText(/New task/i), 'Confirmed v2 task');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));
    expect(await within(dialog).findByText(/Plan saved/i)).toBeInTheDocument();
    expect(within(dialog).getByText('Confirmed v2 task')).toBeInTheDocument();

    // Now the stale v1 GET resolves late -> must NOT regress or replace Confirmed v2 task
    await act(async () => {
      releaseLateGet();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(within(dialog).getByText('Confirmed v2 task')).toBeInTheDocument();
    expect(within(dialog).getByText('Original v1 task')).toBeInTheDocument();
  });

  it('blocks edits while a PUT save or conflict reload is in flight', async () => {
    const user = userEvent.setup();
    let releasePut!: () => void;
    const putGate = new Promise<void>((resolve) => {
      releasePut = resolve;
    });

    const initialPlan = makePlan({
      version: 1,
      items: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          text: 'Existing task',
          done: false,
        },
      ],
    });

    stub.setRoute('GET', '/api/users/study-plan', {
      status: 200,
      body: { ok: true, plan: structuredClone(initialPlan) },
    });
    stub.setRoute('PUT', '/api/users/study-plan', async (req) => {
      await putGate;
      const body = req.jsonBody as StudyPlan;
      return {
        status: 200,
        body: {
          ok: true,
          plan: {
            version: body.version + 1,
            items: structuredClone(body.items),
            currentId: body.currentId,
          },
        },
      };
    });

    render(<Dashboard currentUser={fixtureUser} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText('Existing task')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/New task/i), 'Pending save task');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));

    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));

    // While PUT is in flight, all edit controls must be disabled
    await waitFor(() => expect(within(dialog).getByLabelText(/New task/i)).toBeDisabled());
    expect(within(dialog).getByRole('button', { name: /Add task/i })).toBeDisabled();
    const firstRow = within(dialog).getAllByRole('listitem')[0];
    expect(within(firstRow).getByRole('checkbox')).toBeDisabled();
    expect(within(firstRow).getByRole('button', { name: /Set .* as current task/i })).toBeDisabled();
    expect(within(firstRow).getByRole('button', { name: /Edit/i })).toBeDisabled();
    expect(within(firstRow).getByRole('button', { name: /Remove/i })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /^Cancel$/i })).toBeDisabled();

    await act(async () => {
      releasePut();
    });
    expect(await within(dialog).findByText(/Plan saved/i)).toBeInTheDocument();
  });

  it('preserves draft and conflict warning when a 409 conflict reload fails with 500, and accepts only a successful reload', async () => {
    const user = userEvent.setup();

    stub.setRoute(
      'GET',
      '/api/users/study-plan',
      {
        status: 200,
        body: {
          ok: true,
          plan: makePlan({
            version: 1,
            items: [
              {
                id: '33333333-3333-4333-8333-333333333333',
                text: 'Baseline v1 task',
                done: false,
              },
            ],
          }),
        },
      },
      {
        status: 500,
        body: { ok: false, code: 'INTERNAL', message: 'Temporary server failure' },
      },
      {
        status: 200,
        body: {
          ok: true,
          plan: makePlan({
            version: 3,
            items: [
              {
                id: '44444444-4444-4444-8444-444444444444',
                text: 'Recovered server v3 task',
                done: false,
              },
            ],
          }),
        },
      },
    );

    stub.setRoute('PUT', '/api/users/study-plan', {
      status: 409,
      body: {
        ok: false,
        code: 'INVALID_STATE',
        message: 'Your study plan changed elsewhere. Reload to continue.',
      },
    });

    render(<Dashboard currentUser={fixtureUser} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText('Baseline v1 task')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/New task/i), 'Unsaved conflict draft');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/discard/i);
    expect(within(dialog).getByText('Unsaved conflict draft')).toBeInTheDocument();

    // First reload fails with 500 -> draft AND conflict warning must remain intact
    await user.click(within(dialog).getByRole('button', { name: /Reload latest plan/i }));
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: /Reload latest plan/i })).toBeEnabled();
    });
    expect(within(dialog).getByText('Unsaved conflict draft')).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/discard/i);

    // Second reload succeeds with v3 -> replaces draft and clears conflict
    await user.click(within(dialog).getByRole('button', { name: /Reload latest plan/i }));
    expect(await within(dialog).findByText('Recovered server v3 task')).toBeInTheDocument();
    expect(within(dialog).queryByText('Unsaved conflict draft')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Reload latest plan/i })).not.toBeInTheDocument();
  });

  it('rejects Unicode Cc, Zl, and Zp characters including U+0085, U+2028, and U+2029 in planDraft and UI', async () => {
    const forbiddenSamples = [
      'Line\u0085break',
      'Line\u2028separator',
      'Paragraph\u2029separator',
      'C1\u009fcontrol',
      'Tab\tchar',
      'Newline\nchar',
    ];

    for (const sample of forbiddenSamples) {
      const result = validatePlanItemText(sample);
      expect(result.ok, `Expected "${JSON.stringify(sample)}" to be rejected`).toBe(false);
    }

    const user = userEvent.setup();
    render(<Dashboard currentUser={fixtureUser} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    const newInput = await within(dialog).findByLabelText(/New task/i);
    const addBtn = within(dialog).getByRole('button', { name: /Add task/i });

    for (const sample of ['Line\u0085break', 'Line\u2028sep', 'Para\u2029sep']) {
      fireEvent.change(newInput, { target: { value: sample } });
      await user.click(addBtn);
      expect(newInput).toHaveAttribute('aria-invalid', 'true');
    }
  });
});
