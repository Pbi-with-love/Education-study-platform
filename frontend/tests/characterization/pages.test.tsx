import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import { render } from '../helpers/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Dashboard from '../../src/pages/Dashboard';
import Explore from '../../src/pages/Explore';
import Profile from '../../src/pages/Profile';
import { setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureKnowledgeFeed,
  fixtureLobby,
  fixtureSkillTree,
  fixtureTrendingTopics,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

describe('Explore, Dashboard, and Profile characterization', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken('pages-tok');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/topics/trending': { status: 200, body: fixtureTrendingTopics },
      'GET /api/rooms/knowledge-feed': { status: 200, body: fixtureKnowledgeFeed },
      'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
      'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
      'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
      'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
      'GET /api/users/feed': { status: 200, body: fixtureUserFeed },
      'PUT /api/users/profile': (req) => {
        const body = req.jsonBody as Record<string, string>;
        return {
          status: 200,
          body: {
            ok: true,
            user: {
              userId: fixtureUser.id,
              username: body.username || fixtureUser.username,
              displayName: body.displayName || fixtureUser.displayName,
              bio: body.bio || fixtureUserProfile.user.bio,
              headline: body.headline || fixtureUser.headline,
              avatarUrl: fixtureUser.avatarUrl,
              level: fixtureUser.level,
              reputationScore: '240.00',
            },
          },
        };
      },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('Explore fetches rooms, trending topics, and knowledge feed and renders them', async () => {
    render(
      <Explore
        setScreen={() => {}}
        currentUser={fixtureUser}
        searchQuery=""
        setSearchQuery={() => {}}
      />,
    );

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(screen.getAllByText('DSA - Graph Sprint').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Algorithms')).toBeInTheDocument();
    expect(screen.getByText(/Use BFS for unweighted shortest paths/)).toBeInTheDocument();

    const paths = stub.calls.map((c) => `${c.method} ${c.path}`);
    expect(paths).toContain('GET /api/rooms');
    expect(paths).toContain('GET /api/topics/trending');
    expect(paths).toContain('GET /api/rooms/knowledge-feed');
  });

  it('Dashboard fetches metrics, achievements, profile, and skill-tree and renders them', async () => {
    render(<Dashboard currentUser={fixtureUser} />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(screen.getByText(/Welcome back, Alex Rivera/)).toBeInTheDocument();
    expect(screen.getByText('Algorithms')).toBeInTheDocument();
    expect(screen.getByText('6.0')).toBeInTheDocument();

    const paths = stub.calls.map((c) => `${c.method} ${c.path}`);
    expect(paths).toContain('GET /api/users/metrics');
    expect(paths).toContain('GET /api/users/achievements');
    expect(paths).toContain('GET /api/users/profile');
    expect(paths).toContain('GET /api/users/skill-tree');
  });

  it('Profile fetches profile, skills, achievements, feed and saves updates via PUT /api/users/profile', async () => {
    const user = userEvent.setup();
    render(<Profile currentUser={fixtureUser} />);

    expect(await screen.findByText('Alex Rivera')).toBeInTheDocument();
    expect(screen.getByText('Distributed Systems Learner')).toBeInTheDocument();
    expect(screen.getByText('Focus Master')).toBeInTheDocument();
    expect(screen.getByText('Joined DSA - Graph Sprint')).toBeInTheDocument();

    const paths = stub.calls.map((c) => `${c.method} ${c.path}`);
    expect(paths).toContain('GET /api/users/profile');
    expect(paths).toContain('GET /api/users/skill-tree');
    expect(paths).toContain('GET /api/users/achievements');
    expect(paths).toContain('GET /api/users/feed');

    // Open Edit modal, update headline, save
    await user.click(screen.getByRole('button', { name: /Edit Neural Profile/i }));
    const headlineInput = screen.getByPlaceholderText('Your headline');
    await user.clear(headlineInput);
    await user.type(headlineInput, 'Systems Architect');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(screen.getByText('Systems Architect')).toBeInTheDocument();
    });

    const putCall = stub.calls.find(
      (c) => c.method === 'PUT' && c.path === '/api/users/profile',
    );
    expect(putCall).toBeDefined();
    expect(putCall?.jsonBody).toEqual({
      displayName: 'Alex Rivera',
      username: 'alexrivera',
      headline: 'Systems Architect',
      bio: 'Exploring graph theory and distributed consensus.',
    });
  });
});
