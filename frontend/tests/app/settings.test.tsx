import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { setAccessToken } from '../../src/lib/http';
import { getPreference, setPreference } from '../../src/lib/preferences';
import { enterRoom, installAppStub, renderAt } from '../helpers/app';
import { fixtureOnboardingWithTopics } from '../helpers/fixtures';

describe('Settings: Delete account and silent room end (spec 030)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingWithTopics,
    });
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  async function openDeleteDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  }

  it('lists the consequences, disables delete while empty, and clears password on close', async () => {
    const user = userEvent.setup();
    renderAt('/settings');

    await openDeleteDialog(user);
    const dialog = within(screen.getByRole('dialog'));
    expect(
      dialog.getByText('Your profile, study history, goals, achievements and settings are erased.'),
    ).toBeInTheDocument();
    expect(
      dialog.getByText('Your messages and questions stay, without your name.'),
    ).toBeInTheDocument();
    expect(
      dialog.getByText('Rooms you host go to a moderator or someone in the room, or close.'),
    ).toBeInTheDocument();
    expect(dialog.getByText("Your posts are erased. Your words quoted in other people's posts are gone from them.")).toBeInTheDocument();
    expect(dialog.getByText('This cannot be undone.')).toBeInTheDocument();
    expect(dialog.getByText('You may want to download your data first.')).toBeInTheDocument();

    const submit = screen.getByRole('button', { name: 'Delete my account' });
    expect(submit).toBeDisabled();

    const pwInput = screen.getByLabelText('Password');
    await user.type(pwInput, 'my-secret');
    expect(submit).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await openDeleteDialog(user);
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });

  it('shows field error on WRONG_PASSWORD and keeps the user logged in', async () => {
    const user = userEvent.setup();
    stub.setRoute('DELETE', '/api/users/me', {
      status: 403,
      body: { ok: false, code: 'WRONG_PASSWORD', message: 'Wrong password.' },
    });

    renderAt('/settings');
    await openDeleteDialog(user);
    await user.type(screen.getByLabelText('Password'), 'wrongpass');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    expect(await screen.findByText('The password is not correct.')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(window.location.pathname).toBe('/settings');
  });

  it('shows rate-limit message on RATE_LIMITED and fallback on network failure', async () => {
    const user = userEvent.setup();
    stub.setRoute('DELETE', '/api/users/me', {
      status: 429,
      body: { ok: false, code: 'RATE_LIMITED', message: 'Too many requests.' },
    });

    renderAt('/settings');
    await openDeleteDialog(user);
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    expect(
      await screen.findByText('Too many tries. Wait 15 minutes and try again.'),
    ).toBeInTheDocument();

    // Network failure (no answer)
    stub.setRoute('DELETE', '/api/users/me', () => {
      throw new TypeError('Failed to fetch');
    });
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));
    expect(
      await screen.findByText('Something went wrong. Please try again.'),
    ).toBeInTheDocument();
  });

  it('keeps Esc disabled while delete is running', async () => {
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

    renderAt('/settings');
    await openDeleteDialog(user);
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    expect(screen.getByRole('button', { name: /Deleting/i })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    resolveDelete({ status: 403, body: { ok: false, code: 'WRONG_PASSWORD', message: 'Bad' } });
    expect(await screen.findByText('The password is not correct.')).toBeInTheDocument();
  });

  it('keeps the room stay alive when DELETE returns LAST_ADMIN', async () => {
    const user = userEvent.setup();
    stub.setRoute('DELETE', '/api/users/me', {
      status: 409,
      body: { ok: false, code: 'LAST_ADMIN', message: 'Last admin.' },
    });

    await enterRoom(user, fakeSocket);
    // Navigate to Settings while still in the room
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await openDeleteDialog(user);
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    expect(
      await screen.findByText('You are the only admin. Make someone else an admin first.'),
    ).toBeInTheDocument();
    expect(fakeSocket.connected).toBe(true);
  });

  it('ends the room silently when server disconnects before DELETE 200, clears storage, and goes to Landing', async () => {
    const user = userEvent.setup();
    const stopTrack = vi.fn();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [{ kind: 'video', enabled: true, stop: stopTrack }],
          getAudioTracks: () => [],
          getVideoTracks: () => [{ kind: 'video', enabled: true, stop: stopTrack }],
        })),
      },
    });

    setPreference('focusMode', true);
    window.localStorage.setItem('nexus.custom.key', '1');

    let resolveDelete!: (res: { status: number; body: unknown }) => void;
    stub.setRoute(
      'DELETE',
      '/api/users/me',
      () =>
        new Promise((resolve) => {
          resolveDelete = resolve;
        }),
    );

    await enterRoom(user, fakeSocket);
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await openDeleteDialog(user);
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    // Server closes hosted room & drops socket BEFORE answering DELETE 200
    await act(async () => {
      fakeSocket.trigger('room:closed', {
        roomId: 'room-1',
        closedByUserId: 'user-1',
        message: 'The room host has closed this room.',
      });
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'io server disconnect');
    });

    // No reconnect or closed text shown while delete is in flight
    expect(screen.queryByText(/reconnect/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/closed this room/i)).not.toBeInTheDocument();

    // Now DELETE answers 200
    await act(async () => {
      resolveDelete({ status: 200, body: { ok: true } });
    });

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(await screen.findByText('Your account was deleted.')).toBeInTheDocument();
    expect(screen.queryByText(/reconnect/i)).not.toBeInTheDocument();

    // App storage & preference memory cleared
    expect(window.localStorage.getItem('nexus.preference.focusMode')).toBeNull();
    expect(window.localStorage.getItem('nexus.custom.key')).toBeNull();
    expect(getPreference('focusMode', false)).toBe(false);

    // Navigating back to /settings shows nothing of the account (redirects to /login)
    window.history.pushState(null, '', '/settings');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
  });

  it('completes account deletion even if the user navigates Back while the request runs', async () => {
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
    await openDeleteDialog(user);
    await user.type(screen.getByLabelText('Password'), 'pass1234');
    await user.click(screen.getByRole('button', { name: 'Delete my account' }));

    // Navigate away mid-request
    await act(async () => {
      window.history.back();
    });
    await waitFor(() => expect(window.location.pathname).toBe('/explore'));

    await act(async () => {
      resolveDelete({ status: 200, body: { ok: true } });
    });

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(await screen.findByText('Your account was deleted.')).toBeInTheDocument();
  });
});
