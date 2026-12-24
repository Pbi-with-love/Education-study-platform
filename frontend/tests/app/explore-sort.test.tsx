import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import {
  fixtureLobby,
  fixtureOnboardingPending,
  fixtureOnboardingWithTopics,
  fixturePublicRoom,
} from '../helpers/fixtures';

describe('Explore sort, onboarding card, and plurals (spec 030)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
    const roomsRoute = { status: 200, body: { ...fixtureLobby, publicRooms: [fixturePublicRoom] } };
    stub.setRoute('GET', '/api/rooms', roomsRoute);
    stub.setRoute('GET', '/api/rooms?*', roomsRoute);
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  const roomCalls = () =>
    stub.calls.filter((c) => c.method === 'GET' && /^\/api\/rooms(\?|$)/.test(c.path));
  const lastQuery = () =>
    Object.fromEntries(new URL(roomCalls().at(-1)!.path, 'http://x').searchParams);

  it('requests sort=for_you by default and hides Sort control when user has no topics', async () => {
    renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });

    expect(lastQuery()).toEqual({ sort: 'for_you' });
    expect(screen.queryByRole('combobox', { name: 'Sort' })).not.toBeInTheDocument();
  });

  it('shows Sort control with topics, puts sort=popular in URL and request, resets page, and keeps it on Clear filters', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingWithTopics,
    });

    renderAt('/explore?level=beginner&page=2');
    await screen.findByRole('heading', { name: 'Study rooms' });

    const sortControl = screen.getByRole('combobox', { name: 'Sort' });
    expect(sortControl).toHaveTextContent('For you');

    await user.click(sortControl);
    await user.click(await screen.findByRole('option', { name: 'Most people' }));

    await waitFor(() =>
      expect(lastQuery()).toEqual({ level: 'beginner', sort: 'popular' }),
    );
    expect(window.location.search).toContain('sort=popular');
    expect(window.location.search).not.toContain('page=');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(window.location.search).toBe('?sort=popular'));
    expect(lastQuery()).toEqual({ sort: 'popular' });
  });

  it('shows the onboarding card when done is false, opens /onboarding on Choose topics, and hides on Skip', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingPending,
    });
    stub.setRoute('PUT', '/api/users/onboarding', {
      status: 200,
      body: { ...fixtureOnboardingPending, onboarding: { ...fixtureOnboardingPending.onboarding, done: true } },
    });

    renderAt('/explore');
    expect(
      await screen.findByText('Tell us what you study and we put matching rooms first.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Skip' }));

    await waitFor(() => {
      expect(
        screen.queryByText('Tell us what you study and we put matching rooms first.'),
      ).not.toBeInTheDocument();
    });
    const putCall = stub.calls.find((c) => c.method === 'PUT' && c.path === '/api/users/onboarding');
    expect(putCall?.jsonBody).toMatchObject({ skip: true });
  });

  it('hides the onboarding card locally even when Skip fails', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingPending,
    });
    stub.setRoute('PUT', '/api/users/onboarding', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Boom' },
    });

    renderAt('/explore');
    expect(
      await screen.findByText('Tell us what you study and we put matching rooms first.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Skip' }));

    await waitFor(() => {
      expect(
        screen.queryByText('Tell us what you study and we put matching rooms first.'),
      ).not.toBeInTheDocument();
    });
    expect(stub.calls.some((c) => c.method === 'PUT' && c.path === '/api/users/onboarding')).toBe(
      true,
    );
  });

  it('navigates to /onboarding when Choose topics is clicked on the card', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingPending,
    });

    renderAt('/explore');
    await user.click(await screen.findByRole('button', { name: 'Choose topics' }));

    expect(await screen.findByText('What do you study?')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/onboarding');
  });

  it('shows no onboarding card and no error when GET /api/users/onboarding fails', async () => {
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Fail' },
    });

    renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });

    expect(
      screen.queryByText('Tell us what you study and we put matching rooms first.'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Failed to load explore data.')).not.toBeInTheDocument();
  });

  it('uses singular counted words on Explore trending topics at count 1', async () => {
    stub.setRoute('GET', '/api/topics/trending', {
      status: 200,
      body: {
        ok: true,
        topics: [
          {
            id: 't-1',
            name: 'Algorithms',
            category: 'programming',
            slug: 'algorithms',
            levelHint: 'intermediate',
            roomCount: 1,
            learnerCount: 1,
          },
        ],
      },
    });

    renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });

    expect(screen.getByText(/1 room/)).toBeInTheDocument();
    expect(screen.queryByText(/1 rooms/)).not.toBeInTheDocument();
    expect(screen.getByText(/1 learner/)).toBeInTheDocument();
    expect(screen.queryByText(/1 learners/)).not.toBeInTheDocument();
  });
});
