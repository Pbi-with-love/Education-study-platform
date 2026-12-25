import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { socialEmptySharing } from '../helpers/social';

describe('Spec 046: a switch and the loads around it', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('loads the server value again after a failed switch', async () => {
    const user = userEvent.setup();
    let stored = false;
    stub.setRoute('GET', '/api/social/sharing', () => ({
      status: 200,
      body: { ok: true, sharing: { ...socialEmptySharing, goals: stored } },
    }));
    // The server saved the switch, but the answer was lost.
    stub.setRoute('PUT', '/api/social/sharing', () => {
      stored = true;
      return { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } };
    });

    renderAt('/settings');
    const heading = await screen.findByRole('heading', { name: 'What I share' });
    const section = within(heading.closest('section')!);
    const goals = await section.findByRole('switch', { name: 'Goals reached' });
    await user.click(goals);

    expect(await section.findByRole('alert')).toHaveTextContent(/Something went wrong/);
    await waitFor(() => expect(goals).toHaveAttribute('aria-checked', 'true'));
  });

  it('keeps the answer of a switch when an older load ends after it', async () => {
    const user = userEvent.setup();
    let release: (() => void) | null = null;
    let holdNext = false;
    let stored = false;
    stub.setRoute('GET', '/api/social/sharing', () => {
      const body = { ok: true, sharing: { ...socialEmptySharing, goals: stored } };
      if (!holdNext) return { status: 200, body };
      holdNext = false;
      return new Promise((resolve) => {
        release = () => resolve({ status: 200, body });
      });
    });
    stub.setRoute('PUT', '/api/social/sharing', () => {
      stored = true;
      return { status: 200, body: { ok: true, sharing: { ...socialEmptySharing, goals: true } } };
    });

    renderAt('/settings');
    const heading = await screen.findByRole('heading', { name: 'What I share' });
    const section = within(heading.closest('section')!);
    const goals = await section.findByRole('switch', { name: 'Goals reached' });

    holdNext = true;
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(release).not.toBeNull());
    await user.click(goals);
    await waitFor(() => expect(goals).toHaveAttribute('aria-checked', 'true'));

    release!();
    await new Promise((r) => setTimeout(r, 0));
    expect(goals).toHaveAttribute('aria-checked', 'true');
  });
});
