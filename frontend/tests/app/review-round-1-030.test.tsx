import { act, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ActiveRoomsSection from '../../src/features/explore/ActiveRoomsSection';
import Dashboard from '../../src/pages/Dashboard';
import Profile from '../../src/pages/Profile';
import { setAccessToken } from '../../src/lib/http';
import { getPreference, setPreference } from '../../src/lib/preferences';
import { installAppStub, renderAt } from '../helpers/app';
import {
  fixtureOnboardingWithTopics,
  fixturePublicRoom,
  fixtureUser,
  fixtureUserMetrics,
  fixtureUserProfile,
} from '../helpers/fixtures';
import { render } from '../helpers/render';

describe('Spec 030 review round 1: behaviour, look, cleanup', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    window.localStorage.clear();
    stub = installAppStub();
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingWithTopics,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  it('A1: Profile shows Try again when metrics fail alone, disables it while fetching, and repairs metrics', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/metrics', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Metrics down' },
    });

    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });

    expect(await screen.findByText('Alex Rivera')).toBeInTheDocument();
    expect(await screen.findAllByText('Not loaded')).toHaveLength(2);

    let resolveRetry!: (res: { status: number; body: unknown }) => void;
    stub.setRoute(
      'GET',
      '/api/users/metrics',
      () =>
        new Promise((resolve) => {
          resolveRetry = resolve;
        }),
    );

    const retryBtn = screen.getByRole('button', { name: 'Try again' });
    await user.click(retryBtn);
    expect(retryBtn).toBeDisabled();

    resolveRetry({ status: 200, body: fixtureUserMetrics });

    expect(await screen.findByText('4 days')).toBeInTheDocument();
    expect(screen.getByText('6 h')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('A3: Profile edit sends only fields that changed from when the form was opened', async () => {
    const user = userEvent.setup();
    stub.setRoute('PUT', '/api/users/profile', (req) => ({
      status: 200,
      body: {
        ok: true,
        user: {
          userId: fixtureUserProfile.user.id,
          username: fixtureUserProfile.user.username,
          displayName: fixtureUserProfile.user.displayName,
          bio: fixtureUserProfile.user.bio,
          headline:
            (req.jsonBody as { headline?: string } | null)?.headline ??
            fixtureUserProfile.user.headline,
          avatarUrl: fixtureUserProfile.user.avatarUrl,
          level: fixtureUserProfile.user.level,
          reputationScore: fixtureUserProfile.user.reputationScore,
        },
      },
    }));

    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });
    await user.click(await screen.findByRole('button', { name: /Edit Neural Profile/i }));

    const headlineInput = screen.getByLabelText('Headline');
    await user.clear(headlineInput);
    await user.type(headlineInput, 'New Headline');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));

    expect(await screen.findByText('New Headline')).toBeInTheDocument();

    const putCall = stub.calls.find((c) => c.method === 'PUT' && c.path === '/api/users/profile');
    expect(putCall?.jsonBody).toEqual({ headline: 'New Headline' });
  });

  it('A4a: deletion timeout after 30 s unlocks the dialog with unknown-status text and allows retry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

    stub.setRoute(
      'DELETE',
      '/api/users/me',
      () => new Promise(() => {}),
    );

    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));
    expect(screen.getByRole('button', { name: /Deleting/i })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(
      await screen.findByText(/unknown whether/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete my account' })).toBeEnabled();
  });

  it('A4b: deletion retry getting 401 calls session lost and clears nexus.* storage', async () => {
    const user = userEvent.setup();
    setPreference('focusMode', true);
    window.localStorage.setItem('nexus.test.key', '1');

    stub.setRoute('DELETE', '/api/users/me', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'Invalid token.' },
    });

    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'No session.' },
    });
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    await waitFor(() => expect(window.location.pathname).toBe('/login'));
    expect(window.localStorage.getItem('nexus.test.key')).toBeNull();
    expect(getPreference('focusMode', false)).toBe(false);
  });

  it('A4c: a deletion refusal arriving after browser Back shows its reason as a toast', async () => {
    const user = userEvent.setup();
    let resolveDelete!: (res: { status: number; body: unknown }) => void;
    stub.setRoute(
      'DELETE',
      '/api/users/me',
      () =>
        new Promise((resolve) => {
          resolveDelete = resolve;
        }),
    );

    renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    await act(async () => {
      window.history.back();
    });
    await waitFor(() => expect(window.location.pathname).toBe('/explore'));

    await act(async () => {
      resolveDelete({
        status: 403,
        body: { ok: false, code: 'WRONG_PASSWORD', message: 'Wrong password.' },
      });
    });

    expect(await screen.findByText('The password is not correct.')).toBeInTheDocument();
  });

  it('A5: after Save in Settings, focus stays on the Save button', async () => {
    const user = userEvent.setup();
    stub.setRoute('PUT', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingWithTopics,
    });

    renderAt('/settings');
    const saveBtn = await screen.findByRole('button', { name: 'Save' });
    await user.click(saveBtn);

    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  });

  it('B: Dashboard says "Minutes per day, last seven days" and Profile puts Topics heading inside its Card', async () => {
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const { unmount } = render(<Dashboard currentUser={fixtureUser} />);
    expect(await screen.findByText('Minutes per day, last seven days')).toBeInTheDocument();
    unmount();

    render(<Profile currentUser={fixtureUser} />, { wrapper: MemoryRouter });
    const topicsHeading = await screen.findByRole('heading', { name: 'Topics' });
    expect(topicsHeading.closest('[data-slot="card"]')).not.toBeNull();
    void scrollSpy;
  });

  it('B: handleAccountDeleted scrolls Landing to the top', async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    stub.setRoute('DELETE', '/api/users/me', { status: 200, body: { ok: true } });

    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(scrollSpy).toHaveBeenCalledWith(0, 0);
  });

  it('D: ActiveRoomsSection uses singular counted words at 1', () => {
    render(
      <ActiveRoomsSection
        query="graph"
        searchQuery="graph"
        filteredRooms={[{ ...fixturePublicRoom, participantCount: 1 }]}
        roomsSectionRef={{ current: null }}
        onJoinRoom={vi.fn()}
      />,
    );

    expect(screen.getByText('1 result')).toBeInTheDocument();
    expect(screen.getByText(/1 active learner/)).toBeInTheDocument();
    expect(screen.queryByText(/1 active learners/)).not.toBeInTheDocument();
  });
});
