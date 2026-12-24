import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dashboard from '../../src/pages/Dashboard';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub, type StubResponse } from '../helpers/fetch-stub';
import {
  fixtureSkillTree,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';
import { render } from '../helpers/render';

const neverSettles = () => new Promise<StubResponse>(() => {});

describe('Dashboard (spec 030)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken('dash-030-tok');
    stub = installFetchStub({
      'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
      'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
      'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
      'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('renders measured metrics, 7-day chart in received order with no bar at 0, and topics without percentages or removed words', async () => {
    const { container } = render(<Dashboard currentUser={fixtureUser} onFindRoom={vi.fn()} />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(await screen.findByText(/Welcome back, Alex Rivera/)).toBeInTheDocument();
    expect(await screen.findByText('6 h')).toBeInTheDocument();
    expect(screen.getByText('4 h')).toBeInTheDocument();
    expect(
      screen.getByText('Focus time is the time you were in a room while a focus timer ran.'),
    ).toBeInTheDocument();

    // 7 days in received order, last is "Today"; 2026-12-17 has 0 min -> 6 bars total
    const items = container.querySelectorAll('ol li');
    expect(items).toHaveLength(7);
    expect(items[0]?.textContent).toContain('Mon');
    expect(items[0]?.textContent).toContain('45 min');
    expect(items[3]?.textContent).toContain('Thu');
    expect(items[3]?.textContent).toContain('0 min');
    expect(items[3]?.querySelector('[data-gradient="chart"]')).toBeNull();
    expect(items[6]?.textContent).toContain('Today');
    expect(container.querySelectorAll('[data-gradient="chart"]')).toHaveLength(6);

    // Cards
    expect(screen.getByText('Day streak')).toBeInTheDocument();
    expect(screen.getByText('4 days')).toBeInTheDocument();
    expect(
      screen.getByText('A day counts when you complete a focus timer.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Rooms Joined')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('Messages Sent')).toBeInTheDocument();
    expect(screen.getByText('85')).toBeInTheDocument();
    expect(screen.getByText('Achievements')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();

    // Topics with minutes and sessions, no percentages
    expect(screen.getByText('Algorithms')).toBeInTheDocument();
    expect(screen.getByText('3 h 30 min')).toBeInTheDocument();
    expect(screen.getByText('6 sessions')).toBeInTheDocument();
    expect(screen.getByText('System Design')).toBeInTheDocument();
    expect(screen.getByText('2 h 30 min')).toBeInTheDocument();
    expect(screen.getByText('4 sessions')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d+%/);

    // Removed copy
    expect(screen.queryByText(/Recap/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Deep Work/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Collaborative/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/days active/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Total Focus/i)).not.toBeInTheDocument();
  });

  it('uses singular counted words at 1', async () => {
    stub.setRoute('GET', '/api/users/metrics', {
      status: 200,
      body: { ...fixtureUserMetrics, currentStreak: 1 },
    });
    stub.setRoute('GET', '/api/users/skill-tree', {
      status: 200,
      body: {
        ok: true,
        skills: [{ ...fixtureSkillTree.skills[0], sessionsJoined: 1 }],
      },
    });

    render(<Dashboard currentUser={fixtureUser} onFindRoom={vi.fn()} />);

    expect(await screen.findByText('1 day')).toBeInTheDocument();
    expect(await screen.findByText('1 session')).toBeInTheDocument();
  });

  it('shows a single honest empty card when totalMinutes is 0 and calls onFindRoom', async () => {
    const user = userEvent.setup();
    const onFindRoom = vi.fn();
    stub.setRoute('GET', '/api/users/metrics', {
      status: 200,
      body: {
        ...fixtureUserMetrics,
        totalMinutes: 0,
        focusMinutes: 0,
        currentStreak: 0,
        weeklyMinutes: fixtureUserMetrics.weeklyMinutes.map((d) => ({ ...d, minutes: 0 })),
      },
    });

    render(<Dashboard currentUser={fixtureUser} onFindRoom={onFindRoom} />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(
      await screen.findByText(
        'Nothing measured yet. Your study time appears here after your first session.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Study Velocity')).toBeInTheDocument();
    expect(screen.queryByText('Rooms Joined')).not.toBeInTheDocument();
    expect(screen.queryByText('Algorithms')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Find a room' }));
    expect(onFindRoom).toHaveBeenCalledTimes(1);
  });

  it('shows no digits while queries are still loading', () => {
    stub.setRoute('GET', '/api/users/metrics', neverSettles);
    stub.setRoute('GET', '/api/users/achievements', neverSettles);
    stub.setRoute('GET', '/api/users/profile', neverSettles);
    stub.setRoute('GET', '/api/users/skill-tree', neverSettles);

    const { container } = render(<Dashboard currentUser={fixtureUser} onFindRoom={vi.fn()} />);

    expect(screen.getByText('Weekly Wrap')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d/);
  });

  it('isolates metrics failure to its own cards and repairs it on Try again', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/metrics', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Boom' },
    });

    render(<Dashboard currentUser={fixtureUser} onFindRoom={vi.fn()} />);

    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    expect(screen.getAllByText('Not loaded')).toHaveLength(3);
    // Other cards still loaded
    expect(await screen.findByText('Algorithms')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();

    stub.setRoute('GET', '/api/users/metrics', { status: 200, body: fixtureUserMetrics });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('6 h')).toBeInTheDocument();
    expect(screen.queryByText('Could not load this.')).not.toBeInTheDocument();
  });

  it('isolates achievements failure to its cell and repairs it on Try again', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/achievements', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Boom' },
    });

    render(<Dashboard currentUser={fixtureUser} onFindRoom={vi.fn()} />);

    expect(await screen.findByText('6 h')).toBeInTheDocument();
    expect(await screen.findByText('Not loaded')).toBeInTheDocument();
    expect(screen.getByText('Algorithms')).toBeInTheDocument();

    stub.setRoute('GET', '/api/users/achievements', { status: 200, body: fixtureUserAchievements });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(screen.queryByText('Not loaded')).not.toBeInTheDocument();
    });
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('isolates skill-tree failure to Topics card and repairs it on Try again', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/skill-tree', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Boom' },
    });

    render(<Dashboard currentUser={fixtureUser} onFindRoom={vi.fn()} />);

    expect(await screen.findByText('6 h')).toBeInTheDocument();
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();

    stub.setRoute('GET', '/api/users/skill-tree', { status: 200, body: fixtureSkillTree });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Algorithms')).toBeInTheDocument();
    expect(screen.queryByText('Could not load this.')).not.toBeInTheDocument();
  });
});
