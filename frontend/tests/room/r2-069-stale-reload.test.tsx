import React from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Dashboard from '../../src/pages/Dashboard';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureSkillTree,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';
import { render } from '../helpers/render';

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

describe('Spec 069 stale conflict reload regression', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken('tok-069-stale', fixtureUser.id);
    stub = installFetchStub({
      ...baseDashboardRoutes(),
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('keeps unsaved draft and conflict warning when reload returns older (v1) or same (v2) version, then recovers on newer (v3) reload', async () => {
    const user = userEvent.setup();

    stub.setRoute(
      'GET',
      '/api/users/study-plan',
      {
        status: 200,
        body: {
          ok: true,
          plan: makePlan({
            version: 2,
            items: [
              {
                id: '22222222-2222-4222-8222-222222222222',
                text: 'Baseline v2 task',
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
            version: 1,
            items: [
              {
                id: '11111111-1111-4111-8111-111111111111',
                text: 'Stale v1 task',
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
                id: '22222222-2222-4222-8222-222222222222',
                text: 'Baseline v2 task',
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
            version: 3,
            items: [
              {
                id: '33333333-3333-4333-8333-333333333333',
                text: 'Fresh server v3 task',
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
        message: 'Your study plan changed elsewhere. Reload to load the latest version.',
      },
    });

    render(<Dashboard currentUser={fixtureUser} />);
    await user.click(screen.getByRole('button', { name: /My study plan/i }));
    const dialog = await screen.findByRole('dialog', { name: /My study plan/i });
    expect(await within(dialog).findByText('Baseline v2 task')).toBeInTheDocument();

    // Add unsaved task on v2 and hit 409 conflict
    await user.type(within(dialog).getByLabelText(/New task/i), 'Unsaved draft on v2');
    await user.click(within(dialog).getByRole('button', { name: /Add task/i }));
    await user.click(within(dialog).getByRole('button', { name: /Save plan/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/discard/i);
    expect(within(dialog).getByText('Unsaved draft on v2')).toBeInTheDocument();

    // Reload #1 returns older v1 -> must NOT use cached v2 fallback to wipe draft or clear warning
    await user.click(within(dialog).getByRole('button', { name: /Reload latest plan/i }));
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: /Reload latest plan/i })).toBeEnabled();
    });
    expect(within(dialog).getByText('Unsaved draft on v2')).toBeInTheDocument();
    expect(within(dialog).queryByText('Stale v1 task')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/discard/i);

    // Reload #2 returns same v2 as rejected draft -> must still keep draft and conflict warning
    await user.click(within(dialog).getByRole('button', { name: /Reload latest plan/i }));
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: /Reload latest plan/i })).toBeEnabled();
    });
    expect(within(dialog).getByText('Unsaved draft on v2')).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/discard/i);

    // Reload #3 returns fresh newer v3 -> replaces draft and clears conflict warning
    await user.click(within(dialog).getByRole('button', { name: /Reload latest plan/i }));
    expect(await within(dialog).findByText('Fresh server v3 task')).toBeInTheDocument();
    expect(within(dialog).queryByText('Unsaved draft on v2')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Reload latest plan/i })).not.toBeInTheDocument();
  });
});
