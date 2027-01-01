import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { defaultNotificationSettings } from '../helpers/notifications';

describe('Notification settings on /settings (Spec 040)', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('loads the five switches with exact labels and explanation text, and is reachable from the panel', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/notifications/settings', {
      status: 200,
      body: {
        ok: true,
        settings: {
          ...defaultNotificationSettings,
          mention: false,
        },
      },
    });

    renderAt('/explore');
    await user.click(await screen.findByRole('button', { name: 'Notifications' }));
    const dialog = await screen.findByRole('dialog', { name: 'Notifications' });
    await user.click(within(dialog).getByRole('link', { name: /Notification settings|Settings/i }));

    await waitFor(() => expect(window.location.pathname).toBe('/settings'));
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    expect(
      screen.getByText(
        'Switched off means you do not get them at all, also not in the list. Nexus sends no email.',
      ),
    ).toBeInTheDocument();

    expect(await screen.findByRole('switch', { name: 'Someone mentions me' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByRole('switch', { name: 'Someone answers my question' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: 'My answer is accepted' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: 'A group of mine starts studying' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('switch', { name: 'Someone invites me to a group' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(
      screen.getByRole('switch', { name: 'Someone asks to make my words public' }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(
      screen.getByRole('switch', { name: 'Someone answers my question on the board' }),
    ).toHaveAttribute('aria-checked', 'true');
  });

  it('marks a switch busy while saving, ignores double click, and shows the server value', async () => {
    const user = userEvent.setup();
    let resolvePut!: (res: { status: number; body: unknown }) => void;
    stub.setRoute(
      'PUT',
      '/api/notifications/settings',
      () =>
        new Promise((resolve) => {
          resolvePut = resolve;
        }),
    );

    renderAt('/settings');
    const mentionSwitch = await screen.findByRole('switch', { name: 'Someone mentions me' });
    expect(mentionSwitch).toHaveAttribute('aria-checked', 'true');

    // Click twice rapidly -> only one PUT request sent while busy
    await user.click(mentionSwitch);
    expect(mentionSwitch).toBeDisabled();
    await user.click(mentionSwitch);

    const putCalls = stub.calls.filter(
      (c) => c.method === 'PUT' && c.path === '/api/notifications/settings',
    );
    expect(putCalls).toHaveLength(1);
    expect(putCalls[0].jsonBody).toEqual({ mention: false });

    resolvePut({
      status: 200,
      body: {
        ok: true,
        settings: { ...defaultNotificationSettings, mention: false },
      },
    });

    await waitFor(() => expect(mentionSwitch).not.toBeDisabled());
    expect(mentionSwitch).toHaveAttribute('aria-checked', 'false');
  });

  it('reverts to the server value and shows a reason when a switch update is refused', async () => {
    const user = userEvent.setup();
    stub.setRoute('PUT', '/api/notifications/settings', {
      status: 429,
      body: { ok: false, code: 'RATE_LIMITED', message: 'Too many requests.' },
    });

    renderAt('/settings');
    const inviteSwitch = await screen.findByRole('switch', {
      name: 'Someone invites me to a group',
    });
    expect(inviteSwitch).toHaveAttribute('aria-checked', 'true');

    await user.click(inviteSwitch);

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('Too many tries. Wait a moment and try again.');
    expect(inviteSwitch).toHaveAttribute('aria-checked', 'true');
    expect(inviteSwitch).not.toBeDisabled();
  });

  it('shows a retryable error when notification settings fail to load', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/notifications/settings', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Boom' },
    });

    renderAt('/settings');
    expect(await screen.findByRole('heading', { name: 'Notifications' })).toBeInTheDocument();
    const retryButtons = await screen.findAllByRole('button', { name: /Try again/i });
    expect(retryButtons.length).toBeGreaterThan(0);

    stub.setRoute('GET', '/api/notifications/settings', {
      status: 200,
      body: { ok: true, settings: defaultNotificationSettings },
    });
    await user.click(retryButtons[0]);
    expect(
      await screen.findByRole('switch', { name: 'Someone mentions me' }),
    ).toHaveAttribute('aria-checked', 'true');
  });
});
