import React from 'react';
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { render } from '../helpers/render';
import { installFetchStub } from '../helpers/fetch-stub';
import { setAccessToken } from '../../src/lib/http';
import {
  fixtureSkillTree,
  fixtureUser,
  fixtureUserAchievements,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';

const capturedMotionProps: Array<Record<string, unknown>> = [];
let mockReducedMotion = false;

vi.mock('motion/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('motion/react')>();
  return {
    ...actual,
    useReducedMotion: () => mockReducedMotion,
    motion: new Proxy(actual.motion, {
      get(target, prop, receiver) {
        if (prop === 'div') {
          return React.forwardRef<HTMLDivElement, Record<string, unknown>>((props, ref) => {
            capturedMotionProps.push(props);
            const { initial, animate, exit, transition, ...domProps } = props;
            void initial;
            void animate;
            void exit;
            void transition;
            return <div ref={ref} {...(domProps as React.HTMLAttributes<HTMLDivElement>)} />;
          });
        }
        return Reflect.get(target, prop, receiver);
      },
    }),
  };
});

vi.mock('../../src/app/session', () => ({
  useSession: () => ({
    currentUser: fixtureUser,
    isBootstrapping: false,
    isSubmittingAuth: false,
    authError: '',
    setAuthError: vi.fn(),
    handleAuthSubmit: vi.fn(),
    handleLogout: vi.fn(),
  }),
}));

vi.mock('../../src/pages/StudyRoom', () => ({
  default: () => <div data-testid="mock-study-room" />,
}));

import Dashboard from '../../src/pages/Dashboard';
import { AppShell } from '../../src/app/layout';

describe('Spec 031c: leftovers of 031b', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    capturedMotionProps.length = 0;
    mockReducedMotion = false;
    setAccessToken('leftover-tok');
    stub = installFetchStub({
      'GET /api/users/metrics': {
        status: 200,
        body: { ...fixtureUserMetrics, weeklyMinutes: [] },
      },
      'GET /api/users/achievements': { status: 200, body: fixtureUserAchievements },
      'GET /api/users/profile': {
        status: 200,
        body: {
          ...fixtureUserProfile,
          user: { ...fixtureUserProfile.user, reputationScore: '240.00' },
        },
      },
      'GET /api/users/skill-tree': { status: 200, body: fixtureSkillTree },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('Leftover 1: Dashboard Recap and reputation XP are not shown', async () => {
    render(<Dashboard currentUser={fixtureUser} />);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(await screen.findByText('6 h')).toBeInTheDocument();
    expect(screen.queryByText(/reputation XP/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Recap$/i)).not.toBeInTheDocument();
  });

  it('Leftover 2: AppShell disables page fade when prefers-reduced-motion is enabled', () => {
    mockReducedMotion = true;
    render(
      <MemoryRouter initialEntries={['/explore']}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/explore" element={<div>Explore content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Explore content')).toBeInTheDocument();
    expect(capturedMotionProps.length).toBeGreaterThan(0);

    const pageMotion = capturedMotionProps[capturedMotionProps.length - 1];
    const initial = pageMotion.initial as false | { opacity?: number } | undefined;
    const transition = pageMotion.transition as { duration?: number } | undefined;
    const fadeDisabled =
      initial === false || initial?.opacity === 1 || transition?.duration === 0;

    expect(
      fadeDisabled,
      `Expected page fade to be disabled under reduced motion, got initial=${JSON.stringify(initial)} transition=${JSON.stringify(transition)}`,
    ).toBe(true);
  });
});
