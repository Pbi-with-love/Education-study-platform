import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import {
  fixtureOnboardingPending,
  fixtureOnboardingWithTopics,
  fixtureUser,
} from '../helpers/fixtures';

const SIX_TOPICS = {
  ok: true,
  topics: [
    { id: 'topic-1', slug: 'algorithms', name: 'Algorithms', category: 'programming', levelHint: null },
    { id: 'topic-2', slug: 'system-design', name: 'System Design', category: 'engineering', levelHint: null },
    { id: 'topic-3', slug: 'databases', name: 'Databases', category: 'engineering', levelHint: null },
    { id: 'topic-4', slug: 'networking', name: 'Networking', category: 'engineering', levelHint: null },
    { id: 'topic-5', slug: 'compilers', name: 'Compilers', category: 'programming', levelHint: null },
    { id: 'topic-6', slug: 'security', name: 'Security', category: 'engineering', levelHint: null },
  ],
};

describe('Onboarding flow (spec 030)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
    stub.setRoute('GET', '/api/topics', { status: 200, body: SIX_TOPICS });
    stub.setRoute('GET', '/api/users/onboarding', { status: 200, body: fixtureOnboardingPending });
    stub.setRoute('POST', '/api/auth/register', {
      status: 201,
      body: { ok: true, accessToken: 'reg-tok', user: fixtureUser },
    });
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'login-tok', user: fixtureUser },
    });
    stub.setRoute('PUT', '/api/users/onboarding', (req) => ({
      status: 200,
      body: {
        ok: true,
        onboarding: {
          done: true,
          topics: [{ id: 'topic-1', slug: 'algorithms', name: 'Algorithms' }],
          level: 'intermediate',
          goal: (req.jsonBody as { goal?: string } | null)?.goal ?? null,
          timeZone: (req.jsonBody as { timeZone?: string } | null)?.timeZone ?? null,
        },
      },
    }));
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated visitors on /onboarding to /login', async () => {
    stub.setRoute('POST', '/api/auth/refresh', { status: 401, body: { ok: false, message: 'No session' } });
    renderAt('/onboarding');

    expect(await screen.findByRole('button', { name: /Sign in/i })).toBeInTheDocument();
  });

  it('sends a newly registered user to /onboarding, saves choices with timeZone, then navigates to the wanted page', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', { status: 401, body: { ok: false, message: 'No session' } });

    // Visit /dashboard while logged out -> redirected to /login with state.from='/dashboard'
    renderAt('/dashboard');
    await screen.findByRole('button', { name: /Sign in/i });
    await user.click(screen.getByRole('tab', { name: /Register/i }));

    await user.type(screen.getByPlaceholderText('Alex Rivera'), 'Alex Rivera');
    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: /Create Account/i }));

    expect(await screen.findByText('What do you study?')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Security' });
    expect(window.location.pathname).toBe('/onboarding');

    const saveBtn = screen.getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Algorithms' }));
    expect(screen.getByText('1 of 5 chosen')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Intermediate/i }));
    await user.type(screen.getByLabelText(/Goal/i), 'Master graph algorithms');

    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    expect(await screen.findByText('Weekly Wrap')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/dashboard');

    const putCall = stub.calls.find((c) => c.method === 'PUT' && c.path === '/api/users/onboarding');
    expect(putCall?.jsonBody).toMatchObject({
      topicIds: ['topic-1'],
      level: 'intermediate',
      goal: 'Master graph algorithms',
    });
  });

  it('sends a newly registered user from a room link straight to the room without onboarding', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', { status: 401, body: { ok: false, message: 'No session' } });

    renderAt('/rooms/dsa-graph-sprint');
    await screen.findByRole('button', { name: /Sign in/i });
    await user.click(screen.getByRole('tab', { name: /Register/i }));

    await user.type(screen.getByPlaceholderText('Alex Rivera'), 'Alex Rivera');
    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/rooms/dsa-graph-sprint');
    });
    expect(screen.queryByText('What do you study?')).not.toBeInTheDocument();
  });

  it('never redirects a logged-in user with done: false to /onboarding', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', { status: 401, body: { ok: false, message: 'No session' } });

    renderAt('/login');
    await screen.findByRole('button', { name: /Sign in/i });
    await user.type(screen.getByPlaceholderText('you@example.com'), 'alex@example.com');
    await user.type(screen.getByLabelText('Password'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/explore');
  });

  it('disables the 6th topic with reason when 5 are chosen', async () => {
    const user = userEvent.setup();
    renderAt('/onboarding');

    expect(await screen.findByText('What do you study?')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Security' });
    for (const name of ['Algorithms', 'System Design', 'Databases', 'Networking', 'Compilers']) {
      await user.click(screen.getByRole('button', { name }));
    }

    const limitLine = screen.getByText('5 of 5 chosen. Remove one to choose another.');
    expect(limitLine).toBeInTheDocument();

    const sixth = screen.getByRole('button', { name: 'Security' });
    expect(sixth).toBeDisabled();
    expect(sixth).toHaveAttribute('aria-describedby', limitLine.id);
  });

  it('handles Skip for now and still navigates when skip fails', async () => {
    const user = userEvent.setup();
    stub.setRoute('PUT', '/api/users/onboarding', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Failed' },
    });

    renderAt('/onboarding');
    expect(await screen.findByText('What do you study?')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Security' });

    await user.click(screen.getByRole('button', { name: 'Skip for now' }));

    expect(await screen.findByText('Explore the Network')).toBeInTheDocument();
    const putCall = stub.calls.find((c) => c.method === 'PUT' && c.path === '/api/users/onboarding');
    expect(putCall?.jsonBody).toMatchObject({ skip: true });
  });

  it('keeps choices and shows reason when Save is refused', async () => {
    const user = userEvent.setup();
    stub.setRoute('PUT', '/api/users/onboarding', {
      status: 400,
      body: { ok: false, code: 'INVALID_INPUT', message: 'Unknown time zone.' },
    });

    renderAt('/onboarding');
    expect(await screen.findByText('What do you study?')).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Security' });

    await user.click(screen.getByRole('button', { name: 'Algorithms' }));
    await user.click(screen.getByRole('radio', { name: /Beginner/i }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Unknown time zone.');
    expect(screen.getByRole('button', { name: 'Algorithms' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('radio', { name: /Beginner/i })).toBeChecked();
  });

  it('shows empty topics message and only Skip for now when server returns no topics', async () => {
    stub.setRoute('GET', '/api/topics', { status: 200, body: { ok: true, topics: [] } });
    renderAt('/onboarding');

    expect(await screen.findByText('There are no topics yet.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Skip for now' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('shows saved answers on F5 and keeps a saved topic missing from GET /api/topics', async () => {
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: {
        ...fixtureOnboardingWithTopics,
        onboarding: {
          ...fixtureOnboardingWithTopics.onboarding,
          topics: [
            { id: 'topic-1', slug: 'algorithms', name: 'Algorithms' },
            { id: 'topic-legacy', slug: 'legacy-topic', name: 'Legacy Topic' },
          ],
        },
      },
    });

    renderAt('/onboarding');

    expect(await screen.findByRole('button', { name: 'Legacy Topic' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Algorithms' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('radio', { name: /Intermediate/i })).toBeChecked();
    expect(screen.getByLabelText(/Goal/i)).toHaveValue('Prepare for systems interviews');
  });
});
