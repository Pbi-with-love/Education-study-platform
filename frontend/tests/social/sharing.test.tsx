import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActivityKind, Sharing } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { fixtureOnboardingWithTopics, fixtureTopics } from '../helpers/fixtures';
import { socialEmptySharing } from '../helpers/social';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('Spec 046: What I share section in /settings', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
    stub.setRoute('GET', '/api/users/onboarding', {
      status: 200,
      body: fixtureOnboardingWithTopics,
    });
    stub.setRoute('GET', '/api/topics', { status: 200, body: fixtureTopics });
    stub.setRoute('GET', '/api/notifications/settings', {
      status: 200,
      body: {
        ok: true,
        settings: {
          mention: true,
          question_answered: true,
          answer_accepted: true,
          group_session_started: true,
          group_invited: true,
          note_public_asked: true,
        },
      },
    });
    stub.setRoute('GET', '/api/notifications', {
      status: 200,
      body: { ok: true, notifications: [], hasMore: false, unread: 0 },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  it('shows exact privacy copy and all six switches off at first', async () => {
    renderAt('/settings');

    const heading = await screen.findByRole('heading', { name: 'What I share' });
    const section = heading.closest('section');
    expect(section).not.toBeNull();
    expect(section?.id).toBe('sharing');

    const scope = within(section!);

    for (const label of [
      'Study sessions',
      'Goals reached',
      'Achievements',
      'Public notes and posts',
      'Suggest me to others',
      'Ranking among friends',
    ]) {
      const sw = await scope.findByRole('switch', { name: label });
      expect(sw).toHaveAttribute('aria-checked', 'false');
    }
    expect(
      scope.getByText(
        'Everything is off until you switch it on. Anyone with a Nexus account can follow you without asking. Followers see what you switch on, with your name, from now on and not from before.',
      ),
    ).toBeInTheDocument();
    expect(
      scope.getByText('Switch something off and nobody can load it any more. Your followers stay.'),
    ).toBeInTheDocument();
    expect(
      scope.getByText(
        'While something is on, everyone with an account can also see how many followers you have and how many people you follow.',
      ),
    ).toBeInTheDocument();

    expect(
      scope.getByText(
        'Your study and focus minutes and the topic, after a session in a public room has ended. Never which room.',
      ),
    ).toBeInTheDocument();
    expect(
      scope.getByText('How many goals you reached in a session in a public room. Never what they say.'),
    ).toBeInTheDocument();
    expect(
      scope.getByText(
        'Name, rarity and date. Some also count study in private rooms, so the date can show that you studied that day.',
      ),
    ).toBeInTheDocument();
    expect(
      scope.getByText(
        'Notes you pinned that are public, and your posts. Everyone signed in can read these anyway; this also puts them in your followers\' feed.',
      ),
    ).toBeInTheDocument();
    expect(
      scope.getByText(
        'Other people who switched this on can see your name and what you have in common: topics you chose, your study level, and the part of the day you both usually study. The part of the day comes only from public rooms, from now on. You get suggestions too.',
      ),
    ).toBeInTheDocument();
    expect(
      scope.getByText(
        'It works while you share at least one thing above, because otherwise nobody could follow you.',
      ),
    ).toBeInTheDocument();
  });

  it('shows no switch position while loading and shows retry on failure', async () => {
    const sharingGate = deferred<{ status: number; body: unknown }>();
    const buddiesGate = deferred<{ status: number; body: unknown }>();
    const rankingGate = deferred<{ status: number; body: unknown }>();
    stub.setRoute('GET', '/api/social/sharing', () => sharingGate.promise);
    stub.setRoute('GET', '/api/social/buddies', () => buddiesGate.promise);
    stub.setRoute('GET', '/api/social/ranking', () => rankingGate.promise);

    renderAt('/settings');
    const heading = await screen.findByRole('heading', { name: 'What I share' });
    const section = within(heading.closest('section')!);

    expect(section.queryAllByRole('switch')).toHaveLength(0);

    sharingGate.resolve({ status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } });
    buddiesGate.resolve({ status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } });
    rankingGate.resolve({ status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } });

    // The failures can land apart: a part's own error line is replaced by the one for all three.
    await waitFor(() => {
      expect(section.getByText(/Could not load this|Something went wrong/i)).toBeInTheDocument();
      expect(section.queryAllByRole('switch')).toHaveLength(0);
      expect(section.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
  });

  it('toggles each sharing switch on and off, ignores double clicks while busy, and reverts on refusal', async () => {
    const user = userEvent.setup();
    let state: Sharing = { ...socialEmptySharing };
    const putGates: Array<ReturnType<typeof deferred<{ status: number; body: unknown }>>> = [];
    let putCount = 0;

    stub.setRoute('GET', '/api/social/sharing', () => ({
      status: 200,
      body: { ok: true, sharing: { ...state } },
    }));
    stub.setRoute('PUT', '/api/social/sharing', (_req) => {
      putCount += 1;
      const gate = deferred<{ status: number; body: unknown }>();
      putGates.push(gate);
      return gate.promise;
    });

    renderAt('/settings');
    const heading = await screen.findByRole('heading', { name: 'What I share' });
    const section = within(heading.closest('section')!);

    const cases: Array<{ kind: ActivityKind; label: string }> = [
      { kind: 'sessions', label: 'Study sessions' },
      { kind: 'goals', label: 'Goals reached' },
      { kind: 'achievements', label: 'Achievements' },
      { kind: 'notes', label: 'Public notes and posts' },
    ];

    for (const { kind, label } of cases) {
      const sw = await section.findByRole('switch', { name: label });
      const before = putCount;

      // Double click while first request is in flight sends only one request
      await user.click(sw);
      await user.click(sw);
      expect(putCount).toBe(before + 1);
      expect(sw).toHaveAttribute('aria-busy', 'true');
      expect(sw).toHaveAttribute('aria-checked', 'false');

      state = { ...state, [kind]: true };
      putGates.shift()!.resolve({ status: 200, body: { ok: true, sharing: { ...state } } });

      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));
      expect(sw).not.toHaveAttribute('aria-busy', 'true');

      // Turn back off
      await user.click(sw);
      state = { ...state, [kind]: false };
      putGates.shift()!.resolve({ status: 200, body: { ok: true, sharing: { ...state } } });
      await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'false'));
    }

    // Refusal keeps server value and displays reason
    const sessionsSw = section.getByRole('switch', { name: 'Study sessions' });
    await user.click(sessionsSw);
    putGates.shift()!.resolve({
      status: 429,
      body: { ok: false, code: 'RATE_LIMITED', message: 'Too fast' },
    });
    expect(await section.findByRole('alert')).toHaveTextContent(/Too many tries/i);
    expect(sessionsSw).toHaveAttribute('aria-checked', 'false');
  });

  it('toggles Suggest me to others, prevents double clicks, and reverts on refusal', async () => {
    const user = userEvent.setup();
    let buddiesOn = false;
    let putCount = 0;
    const putGates: Array<ReturnType<typeof deferred<{ status: number; body: unknown }>>> = [];

    stub.setRoute('GET', '/api/social/buddies', () => ({
      status: 200,
      body: {
        ok: true,
        buddies: { on: buddiesOn, reason: buddiesOn ? 'not_sharing' : 'off', people: [], nextAt: null },
      },
    }));
    stub.setRoute('PUT', '/api/social/buddies', () => {
      putCount += 1;
      const gate = deferred<{ status: number; body: unknown }>();
      putGates.push(gate);
      return gate.promise;
    });

    renderAt('/settings');
    const heading = await screen.findByRole('heading', { name: 'What I share' });
    const section = within(heading.closest('section')!);
    const sw = await section.findByRole('switch', { name: 'Suggest me to others' });

    await user.click(sw);
    await user.click(sw);
    expect(putCount).toBe(1);
    expect(sw).toHaveAttribute('aria-busy', 'true');

    buddiesOn = true;
    putGates.shift()!.resolve({ status: 200, body: { ok: true, on: true } });
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));

    // Refusal reverts to server value (true)
    await user.click(sw);
    putGates.shift()!.resolve({
      status: 429,
      body: { ok: false, code: 'RATE_LIMITED', message: 'Slow down' },
    });
    expect(await section.findByRole('alert')).toHaveTextContent(/Too many tries/i);
    expect(sw).toHaveAttribute('aria-checked', 'true');
  });

  it('scrolls to #sharing when opening /settings#sharing', async () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    renderAt('/settings#sharing');
    await screen.findByRole('heading', { name: 'What I share' });

    await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
  });
});
