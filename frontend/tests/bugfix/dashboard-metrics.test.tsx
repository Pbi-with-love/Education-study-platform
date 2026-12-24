import React from 'react';
import { screen } from '@testing-library/react';
import { render } from '../helpers/render';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import Dashboard from '../../src/pages/Dashboard';
import { weekChart } from '../../src/features/progress';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureSkillTree,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

const previousTz = process.env.TZ;
process.env.TZ = 'America/Los_Angeles';

describe('bugfix/dashboard-metrics', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken('dash-tok');
    stub = installFetchStub({
      'GET /api/users/metrics': {
        status: 200,
        body: { ...fixtureUserMetrics, messagesSent: 7 },
      },
      'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
      'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
      'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  afterAll(() => {
    if (previousTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = previousTz;
    }
  });

  it('shows messagesSent count (7) in the Messages Sent tile instead of —', async () => {
    render(<Dashboard currentUser={fixtureUser} />);

    const label = await screen.findByText('Messages Sent');
    const card = label.closest('div')?.parentElement;
    expect(card).not.toBeNull();
    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(card?.textContent).toContain('7');
    expect(card?.textContent).not.toContain('—');
  });

  it('maps YYYY-MM-DD calendar date to the right weekday under America/Los_Angeles', () => {
    // 2026-12-14 is a Monday, 2026-12-15 is Today
    const chart = weekChart([
      { date: '2026-12-14', minutes: 45 },
      { date: '2026-12-15', minutes: 0 },
    ]);
    const mon = chart.find((p) => p.label === 'Mon');
    const today = chart.find((p) => p.label === 'Today');

    expect(mon?.minutes).toBe(45);
    expect(today?.minutes).toBe(0);
  });
});
