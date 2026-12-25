import fs from 'node:fs';
import { MemoryRouter } from 'react-router';
import path from 'node:path';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Landing from '../../src/pages/Landing';
import Profile from '../../src/pages/Profile';
import Topbar from '../../src/components/layout/Topbar';
import { installFetchStub } from '../helpers/fetch-stub';
import {
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserFeed,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

const REMOVED_PATTERNS: RegExp[] = [
  /nexus learning/i,
  /oxford/i,
  /stanford/i,
  /\bMIT\b/,
  /zurich/i,
  /tsinghua/i,
  /unsplash/i,
  /12,408/,
  /1,240/,
  /\b12k\b/i,
  /\b50k\b/i,
  /4\.3k/i,
  /whiteboard/i,
  /spatial audio/i,
  /voice cluster/i,
  /global network/i,
  /thousands of others/i,
  /desk waiting/i,
  /collective focus breeds/i,
  /high-performance learners/i,
  /learning archetype/i,
  /future of collaborative learning/i,
  /relic of the past/i,
  /every corner of the globe/i,
  /all rights reserved/i,
  /scholarship/i,
  /open access form/i,
  /learn more/i,
  /system active/i,
  /focus flow/i,
];

function assertHonestLandingText(container: HTMLElement) {
  const text = container.textContent ?? '';

  expect(text).toMatch(/THE NEXUS OF/i);
  expect(text).toMatch(/SHARED MIND/i);
  expect(text).toContain('© 2026 Nexus');

  const digitTokens = text.match(/\d+/g) ?? [];
  expect(digitTokens.length).toBeGreaterThan(0);
  for (const token of digitTokens) {
    expect(token).toBe('2026');
  }

  for (const pattern of REMOVED_PATTERNS) {
    expect(text).not.toMatch(pattern);
  }

  expect(container.querySelectorAll('a[href="#"]')).toHaveLength(0);

  const images = Array.from(container.querySelectorAll('img'));
  for (const img of images) {
    const src = img.getAttribute('src') ?? '';
    expect(src).not.toMatch(/^(https?:)?\/\//i);
  }
}

describe('honest content (spec 031)', () => {
  describe('Landing', () => {
    it('logged out: honest copy, only 2026 digits, no dead links or external images, every button calls onOpenLogin', async () => {
      const user = userEvent.setup();
      const onStart = vi.fn();
      const onOpenLogin = vi.fn();
      const onLogout = vi.fn();

      const { container } = render(
        <Landing
          currentUser={null}
          onStart={onStart}
          onOpenLogin={onOpenLogin}
          onLogout={onLogout}
        />,
      );

      assertHonestLandingText(container);

      expect(screen.getByRole('button', { name: /^Login$/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Login to Continue/i })).toBeInTheDocument();

      const buttons = screen.getAllByRole('button');
      expect(buttons.length).toBeGreaterThan(0);

      for (const button of buttons) {
        onStart.mockClear();
        onOpenLogin.mockClear();
        onLogout.mockClear();

        await user.click(button);

        expect(onOpenLogin).toHaveBeenCalledTimes(1);
        expect(onStart).not.toHaveBeenCalled();
        expect(onLogout).not.toHaveBeenCalled();
      }
    });

    it('logged in: honest copy, only 2026 digits, no dead links or external images, every button calls onStart or onLogout', async () => {
      const user = userEvent.setup();
      const onStart = vi.fn();
      const onOpenLogin = vi.fn();
      const onLogout = vi.fn();

      const { container } = render(
        <Landing
          currentUser={fixtureUser}
          onStart={onStart}
          onOpenLogin={onOpenLogin}
          onLogout={onLogout}
        />,
      );

      assertHonestLandingText(container);

      expect(screen.getByRole('button', { name: /Enter the Nexus/i })).toBeInTheDocument();

      const buttons = screen.getAllByRole('button');
      expect(buttons.length).toBeGreaterThan(0);

      for (const button of buttons) {
        onStart.mockClear();
        onOpenLogin.mockClear();
        onLogout.mockClear();

        await user.click(button);

        const totalCalls =
          onStart.mock.calls.length +
          onOpenLogin.mock.calls.length +
          onLogout.mock.calls.length;
        expect(totalCalls).toBe(1);
        expect(onOpenLogin).not.toHaveBeenCalled();
      }
    });
  });

  describe('Profile', () => {
    let stub: ReturnType<typeof installFetchStub>;

    const TOPIC_SETS = [
      { count: 0, skills: [] },
      {
        count: 2,
        skills: [
          {
            name: 'Graphs',
            slug: 'graphs',
            category: 'programming',
            proficiencyScore: 0,
            confidenceScore: 0,
            sessionsJoined: 2,
            totalMinutes: 90,
          },
          {
            name: 'Databases',
            slug: 'databases',
            category: 'engineering',
            proficiencyScore: 0,
            confidenceScore: 0,
            sessionsJoined: 1,
            totalMinutes: 45,
          },
        ],
      },
      {
        count: 5,
        skills: [
          {
            name: 'Graphs',
            slug: 'graphs',
            category: 'programming',
            proficiencyScore: 0,
            confidenceScore: 0,
            sessionsJoined: 2,
            totalMinutes: 90,
          },
          {
            name: 'Databases',
            slug: 'databases',
            category: 'engineering',
            proficiencyScore: 0,
            confidenceScore: 0,
            sessionsJoined: 1,
            totalMinutes: 45,
          },
          {
            name: 'Networking',
            slug: 'networking',
            category: 'engineering',
            proficiencyScore: 0,
            confidenceScore: 0,
            sessionsJoined: 3,
            totalMinutes: 120,
          },
          {
            name: 'Concurrency',
            slug: 'concurrency',
            category: 'programming',
            proficiencyScore: 0,
            confidenceScore: 0,
            sessionsJoined: 2,
            totalMinutes: 75,
          },
          {
            name: 'Compilers',
            slug: 'compilers',
            category: 'programming',
            proficiencyScore: 0,
            confidenceScore: 0,
            sessionsJoined: 1,
            totalMinutes: 30,
          },
        ],
      },
    ];

    beforeEach(() => {
      stub = installFetchStub({
        'GET /api/users/profile': { status: 200, body: fixtureUserProfile },
        'GET /api/users/metrics': { status: 200, body: fixtureUserMetrics },
        'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
        'GET /api/users/feed': { status: 200, body: fixtureUserFeed },
        'GET /api/users/skill-tree': { status: 200, body: { ok: true, skills: [] } },
      });
    });

    afterEach(() => {
      stub.restore();
    });

    for (const { count, skills } of TOPIC_SETS) {
      it(`renders no radar and no invented skill names with ${count} topics`, async () => {
        stub.setRoute('GET', '/api/users/skill-tree', {
          status: 200,
          body: { ok: true, skills },
        });

        const queryClient = new QueryClient({
          defaultOptions: { queries: { retry: false } },
        });

        const { container } = render(
          <QueryClientProvider client={queryClient}>
            <MemoryRouter><Profile currentUser={fixtureUser} /></MemoryRouter>
          </QueryClientProvider>,
        );

        await waitFor(() => {
          expect(screen.getByRole("heading", { name: "Desk" })).toBeInTheDocument();
        });

        expect(screen.queryByText(/Skill Archetype/i)).not.toBeInTheDocument();
        expect(screen.queryByRole('img', { name: /radar/i })).not.toBeInTheDocument();
        expect(container.querySelector('svg polygon')).toBeNull();

        const text = container.textContent ?? '';
        expect(text).not.toMatch(/\b(LOGIC|CREATIVITY|SPEED|SOCIAL|FOCUS)\b/);
      });
    }
  });

  describe('Topbar', () => {
    it('bell button has no child besides its icon', () => {
      render(
        <Topbar
          title="Explore"
          currentScreen="explore"
          setScreen={vi.fn()}
          currentUser={fixtureUser}
          onLogout={vi.fn()}
        />,
      );

      const bellButton = screen.getByRole('button', { name: /notifications/i });
      expect(bellButton.children).toHaveLength(1);
      expect(bellButton.children[0].tagName.toLowerCase()).toBe('svg');
    });
  });

  describe('Static metadata files', () => {
    it('index.html has title "Nexus"', () => {
      const html = fs.readFileSync(
        path.resolve(__dirname, '../../index.html'),
        'utf8',
      );
      expect(html).toMatch(/<title>Nexus<\/title>/);
    });

    it('metadata.json names Nexus with one true sentence', () => {
      const meta = JSON.parse(
        fs.readFileSync(path.resolve(__dirname, '../../metadata.json'), 'utf8'),
      ) as { name?: string; description?: string };
      expect(meta.name).toBe('Nexus');
      expect(meta.description).toBeTruthy();
      expect(meta.description).not.toMatch(/nexus learning|high-performance|AI Studio/i);
    });

    it('frontend/README.md is titled "Nexus frontend" with no AI Studio references', () => {
      const readme = fs.readFileSync(
        path.resolve(__dirname, '../../README.md'),
        'utf8',
      );
      expect(readme).toMatch(/^# Nexus frontend/m);
      expect(readme).not.toMatch(/AI Studio/i);
    });
  });
});
