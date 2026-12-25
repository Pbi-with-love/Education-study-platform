import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import {
  fixtureOnboarding,
  fixtureOnboardingWithTopics,
} from '../helpers/fixtures';

describe('Settings page: navigation, preferences, time zone, data export (spec 030)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingWithTopics,
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  it('opens /settings from the Sidebar Settings button and is guarded when logged out', async () => {
    const user = userEvent.setup();
    renderAt('/explore');
    await screen.findByRole('heading', { name: 'Study rooms' });

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { name: 'Settings', level: 2 })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/settings');
  });

  it('redirects unauthenticated visitors on /settings to /login', async () => {
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, message: 'No session' },
    });
    renderAt('/settings');

    expect(await screen.findByRole('button', { name: /Sign in/i })).toBeInTheDocument();
  });

  it('edits study preferences in Settings without Skip and shows Saved. until next change', async () => {
    const user = userEvent.setup();
    stub.setRoute('PUT', '/api/users/onboarding', {
      status: 200,
      body: {
        ok: true,
        onboarding: {
          ...fixtureOnboardingWithTopics.onboarding,
          topics: [
            { id: 'topic-1', slug: 'algorithms', name: 'Algorithms' },
            { id: 'topic-2', slug: 'system-design', name: 'System Design' },
          ],
          level: 'advanced',
        },
      },
    });

    renderAt('/settings');
    expect(await screen.findByRole('button', { name: 'Algorithms' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByRole('button', { name: /Skip/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'System Design' }));
    await user.click(screen.getByRole('radio', { name: /Advanced/i }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Saved.');

    // Changing the form clears the Saved. status
    await user.type(screen.getByLabelText('Goal (optional)'), ' more');
    expect(screen.queryByText('Saved.')).not.toBeInTheDocument();
  });

  it('displays the stored time zone or UTC when none is stored', async () => {
    const { unmount } = renderAt('/settings');
    expect(
      await screen.findByText('Your days are counted in Europe/Berlin.'),
    ).toBeInTheDocument();
    unmount();

    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboarding,
    });
    renderAt('/settings');
    expect(await screen.findByText('Your days are counted in UTC.')).toBeInTheDocument();
  });

  it('downloads nexus-data.json with exported data, shows busy state, and does not display the payload', async () => {
    const user = userEvent.setup();
    let resolveExport!: (res: { status: number; body: unknown }) => void;
    const exportPayload = {
      identity: { secretEmail: 'alex-private-export@example.com' },
      rooms: [],
      sessions: [],
    };
    stub.setRoute(
      'GET',
      '/api/users/me/export',
      () =>
        new Promise((resolve) => {
          resolveExport = resolve;
        }),
    );

    let capturedBlob: Blob | null = null;
    const createObjectURL = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return 'blob:nexus-export-url';
    });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });

    let clickedDownload = '';
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const el = originalCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'a') {
        vi.spyOn(el as HTMLAnchorElement, 'click').mockImplementation(() => {
          clickedDownload = (el as HTMLAnchorElement).download;
        });
      }
      return el;
    });

    renderAt('/settings');
    const downloadBtn = await screen.findByRole('button', { name: 'Download my data' });
    await user.click(downloadBtn);

    expect(screen.getByRole('button', { name: /Preparing your file/i })).toBeDisabled();

    resolveExport({ status: 200, body: exportPayload });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Download my data' })).toBeEnabled();
    });
    expect(clickedDownload).toBe('nexus-data.json');
    expect(capturedBlob).not.toBeNull();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:nexus-export-url');
    // Export payload must never be rendered in the DOM
    expect(screen.queryByText(/alex-private-export@example\.com/)).not.toBeInTheDocument();
  });

  it('shows failure reason when data download fails', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/users/me/export', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Export failed' },
    });

    renderAt('/settings');
    await user.click(await screen.findByRole('button', { name: 'Download my data' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong on our side. Please try again.',
    );
  });
});
