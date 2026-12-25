import React from 'react';
import { MemoryRouter } from 'react-router';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dashboard from '../../src/pages/Dashboard';
import Explore from '../../src/pages/Explore';
import Profile from '../../src/pages/Profile';
import { setAccessToken } from '../../src/lib/http';
import { render } from '../helpers/render';
import { installFetchStub, type StubResponse } from '../helpers/fetch-stub';
import {
  fixtureKnowledgeFeed,
  fixtureLobby,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

const failed = { status: 500, body: { message: 'Server error' } };
const neverSettles = () => new Promise<StubResponse>(() => {});

async function refocus() {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
}

describe('app/refetch after a failed first load', () => {
  let stub: ReturnType<typeof installFetchStub>;
  const callsTo = (path: string) => stub.calls.filter((c) => c.path === path).length;

  beforeEach(() => {
    setAccessToken('refetch-tok');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
      'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
      'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
      'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
      'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
      'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
      'GET /api/users/feed': failed,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    setAccessToken(null);
    stub.restore();
  });

  it('Explore keeps the rooms and the error line while the failed topics query polls again', async () => {
    vi.useFakeTimers();
    stub.setRoute('GET', '/api/topics/trending', failed);
    render(<Explore />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('Failed to load explore data.')).toBeInTheDocument();

    stub.setRoute('GET', '/api/topics/trending', neverSettles);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(callsTo('/api/topics/trending')).toBe(2);
    expect(screen.getByRole('heading', { name: 'DSA - Graph Sprint' })).toBeInTheDocument();
    expect(screen.getByText('Failed to load explore data.')).toBeInTheDocument();
  });

  it('Profile keeps the open edit form while a failed query refetches on refocus', async () => {
    const user = userEvent.setup();
    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });
    await user.click(await screen.findByRole('button', { name: /Edit Neural Profile/i }));
    await user.type(screen.getByLabelText('Headline'), ' draft');

    stub.setRoute('GET', '/api/users/feed', neverSettles);
    await refocus();

    expect(callsTo('/api/users/feed')).toBe(2);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Could not load this.')).toBeInTheDocument();
  });

  it('Dashboard keeps the page while a failed query refetches on refocus', async () => {
    stub.setRoute('GET', '/api/users/metrics', failed);
    render(<Dashboard currentUser={fixtureUser} />);
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();

    stub.setRoute('GET', '/api/users/metrics', neverSettles);
    await refocus();

    expect(callsTo('/api/users/metrics')).toBe(2);
    expect(screen.getByText('Weekly Wrap')).toBeInTheDocument();
    expect(screen.getByText('Could not load this.')).toBeInTheDocument();
  });
});
