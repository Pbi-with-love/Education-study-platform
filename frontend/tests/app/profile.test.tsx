import React from 'react';
import { MemoryRouter } from 'react-router';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Topbar from '../../src/components/layout/Topbar';
import Profile from '../../src/pages/Profile';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub, type StubResponse } from '../helpers/fetch-stub';
import {
  fixtureAchievementEarnedFeedItem,
  fixtureSessionStudiedFeedItem,
  fixtureSkillTree,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';
import { render } from '../helpers/render';

const neverSettles = () => new Promise<StubResponse>(() => {});

describe('Profile and Topbar (spec 030)', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken('profile-030-tok');
    stub = installFetchStub({
      'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
      'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
      'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
      'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
      'GET /api/users/feed': {
        status: 200,
        body: {
          ok: true,
          feed: [
            fixtureSessionStudiedFeedItem,
            fixtureAchievementEarnedFeedItem,
            {
              id: 'act-unknown',
              activity_type: 'custom_event',
              entity_type: 'other',
              entity_id: null,
              summary: 'Custom activity summary',
              metadata: {},
              created_at: '2026-12-18T10:00:00.000Z',
              actor_name: 'Alex Rivera',
              actor_avatar: null,
            },
          ],
        },
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('shows identity, bio, measured stats, topics, visible achievement details and dates, all feed types, and no level/XP/reputation', async () => {
    const user = userEvent.setup();
    const onOpenSummary = vi.fn();
    const onOpenSettings = vi.fn();

    const { container } = render(
      <Profile
        currentUser={fixtureUser}
        onOpenSummary={onOpenSummary}
        onOpenSettings={onOpenSettings}
      />,
      { wrapper: MemoryRouter },
    );

    expect(await screen.findByText('Alex Rivera')).toBeInTheDocument();
    expect(await screen.findByText('Distributed Systems Learner')).toBeInTheDocument();
    expect(
      await screen.findByText('Exploring graph theory and distributed consensus.'),
    ).toBeInTheDocument();

    // Measured stats
    expect(await screen.findByText('4 days')).toBeInTheDocument();
    expect(screen.getByText('6 h')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();

    // No level, XP, reputation, percentages
    expect(screen.queryByText(/Level \d/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/(^|[^a-z])XP\b/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Reputation/i)).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d+%/);

    // Topics from TopicMinutes
    expect(await screen.findByText('Algorithms')).toBeInTheDocument();
    expect(screen.getByText('3 h 30 min')).toBeInTheDocument();
    expect(screen.getByText('6 sessions')).toBeInTheDocument();

    // Achievements: visible description + earned date
    expect(await screen.findByText('First Room')).toBeInTheDocument();
    expect(screen.getByText('Joined your first study room.')).toBeInTheDocument();
    expect(screen.getByText(/Earned 15 Dec 2026/)).toBeInTheDocument();
    expect(screen.getByText('Focus Master')).toBeInTheDocument();
    expect(screen.getByText('Completed 5 Pomodoro focus sessions.')).toBeInTheDocument();

    // Activity feed: session_studied, achievement_earned, unknown
    expect(screen.getByText('Studied 42 min in DSA - Graph Sprint')).toBeInTheDocument();
    expect(screen.getByText('42 min studied · 25 min focus')).toBeInTheDocument();
    expect(screen.getByText('Earned First Room')).toBeInTheDocument();
    expect(screen.getByText('Custom activity summary')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'View summary: Studied 42 min in DSA - Graph Sprint' }),
    );
    expect(onOpenSummary).toHaveBeenCalledWith('session-1');

    // Settings button calls back
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("heading", { name: "Desk" })).toBeInTheDocument();
  });

  it('omits non-numeric metadata parts on session_studied rows', async () => {
    stub.setRoute('GET', '/api/users/feed', {
      status: 200,
      body: {
        ok: true,
        feed: [
          {
            ...fixtureSessionStudiedFeedItem,
            id: 'act-no-nums',
            metadata: { roomId: 'room-1', studyMinutes: 'bad', focusMinutes: null },
          },
        ],
      },
    });

    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });

    expect(
      await screen.findByText('Studied 42 min in DSA - Graph Sprint'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/studied ·/)).not.toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it('shows honest empty states for achievements, activity, and topics', async () => {
    stub.setRoute('GET', '/api/users/achievements', { status: 200, body: { ok: true, achievements: [] } });
    stub.setRoute('GET', '/api/users/feed', { status: 200, body: { ok: true, feed: [] } });
    stub.setRoute('GET', '/api/users/skill-tree', { status: 200, body: { ok: true, skills: [] } });

    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });

    expect(
      await screen.findByText(
        'No achievements yet. You earn the first one by joining a room.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('No activity yet.')).toBeInTheDocument();
    expect(
      screen.getByText('No topics yet. They appear after your first session in a room with a topic.'),
    ).toBeInTheDocument();
  });

  it('shows no digits while queries are pending and hides Edit Neural Profile until profile loads', () => {
    stub.setRoute('GET', '/api/users/profile', neverSettles);
    stub.setRoute('GET', '/api/users/metrics', neverSettles);
    stub.setRoute('GET', '/api/users/skill-tree', neverSettles);
    stub.setRoute('GET', '/api/users/achievements', neverSettles);
    stub.setRoute('GET', '/api/users/feed', neverSettles);

    const { container } = render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });

    expect(screen.queryByRole('button', { name: /Edit Neural Profile/i })).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\d/);
  });

  it('isolates profile failure to ProfileCard and repairs it on Try again', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/profile', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Boom' },
    });

    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    expect(await screen.findByText('Algorithms')).toBeInTheDocument();
    expect(screen.getByText('First Room')).toBeInTheDocument();

    stub.setRoute('GET', '/api/users/profile', { status: 200, body: fixtureUserProfile });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: /Edit Neural Profile/i })).toBeInTheDocument();
  });

  it('isolates skills, achievements, and feed failures to their own sections', async () => {
    stub.setRoute('GET', '/api/users/skill-tree', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Skills fail' },
    });
    stub.setRoute('GET', '/api/users/achievements', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Ach fail' },
    });
    stub.setRoute('GET', '/api/users/feed', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Feed fail' },
    });

    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Alex Rivera')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText('Could not load this.')).toHaveLength(3);
    });
    expect(screen.getByRole("heading", { name: "Desk" })).toBeInTheDocument();
  });

  it('Topbar shows displayName and @username without Level Explorer', () => {
    render(
      <Topbar
        title="Profile"
        currentScreen="profile"
        setScreen={vi.fn()}
        currentUser={fixtureUser}
        onLogout={vi.fn()}
      />,
    );

    expect(screen.getByText('Alex Rivera')).toBeInTheDocument();
    expect(screen.getByText('@alexrivera')).toBeInTheDocument();
    expect(screen.queryByText(/Level \d/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Explorer/i)).not.toBeInTheDocument();
  });
});
