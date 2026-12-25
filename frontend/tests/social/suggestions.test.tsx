import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Buddies } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { makeBuddies, makeBuddy, socialNora, socialSam } from '../helpers/social';

const SAM = socialSam.displayName;
const NEXT = '2026-12-31T00:00:00.000Z';
const NEXT_LINE = /^New suggestions from .*2026\.$/;
const ok = { status: 200, body: { ok: true } };

describe('Spec 046: suggestions', () => {
  let stub: ReturnType<typeof installAppStub>;
  let buddies: Partial<Buddies>;

  beforeEach(() => {
    stub = installAppStub();
    buddies = {};
    stub.setRoute('GET', '/api/social/buddies', () => ({ status: 200, body: makeBuddies(buddies) }));
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  const open = () => renderAt('/people?tab=suggested');
  const row = async (name: string) =>
    within((await screen.findByRole('link', { name })).closest('li')!);
  const count = (method: string, path: string) =>
    stub.calls.filter((c) => c.method === method && c.path === path).length;

  it('says why, only for what is not null, and when new ones come', async () => {
    buddies = {
      people: [
        makeBuddy({
          topics: [
            { id: 'a', name: 'Graphs' },
            { id: 'b', name: 'SQL' },
          ],
        }),
        makeBuddy({ person: socialNora, level: null, dayPart: null }),
      ],
      nextAt: NEXT,
    };
    open();
    const sam = await row(SAM);
    expect(sam.getByText(`@${socialSam.username}`)).toBeInTheDocument();
    expect(sam.getByText('You both study Graphs and SQL.')).toBeInTheDocument();
    expect(sam.getByText('You are both at intermediate level.')).toBeInTheDocument();
    expect(sam.getByText('You both usually study in the evening.')).toBeInTheDocument();
    const nora = await row(socialNora.displayName);
    expect(nora.getByText('You both study Graphs.')).toBeInTheDocument();
    expect(nora.queryByText(/level|usually/)).not.toBeInTheDocument();
    const panel = screen.getByRole('tabpanel', { name: 'Suggested' });
    expect(within(panel).getByRole('link', { name: SAM })).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/%|score|match|rank/i);
    expect(screen.getByText(NEXT_LINE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /refresh/i })).not.toBeInTheDocument();
  });

  it.each([
    ['off', 'Suggestions are off. Switch them on to find people who study the same.', 'What I share', '/settings#sharing'],
    ['not_sharing', 'Share at least one thing first. Otherwise nobody you are suggested to could follow you.', 'What I share', '/settings#sharing'],
    ['no_topics', 'Choose what you study first. Suggestions are people with the same topics.', 'Choose topics', '/settings'],
  ] as const)('explains %s and gives the way on', async (reason, text, label, to) => {
    buddies = { reason, people: [], nextAt: NEXT };
    open();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', to);
    expect(screen.queryByText(NEXT_LINE)).not.toBeInTheDocument();
  });

  it.each(['off', 'not_sharing', 'no_topics'] as const)('explains %s without a next date', async (reason) => {
    buddies = { reason, people: [], nextAt: null };
    open();
    expect(await screen.findByRole('link', { name: /What I share|Choose topics/ })).toBeInTheDocument();
    expect(screen.queryByText(/New suggestions from/)).not.toBeInTheDocument();
  });

  it.each([NEXT, null])('says nobody to suggest, with nextAt %s', async (nextAt) => {
    buddies = { reason: 'none', people: [], nextAt };
    open();
    expect(await screen.findByText('Nobody to suggest right now.')).toBeInTheDocument();
    expect(screen.queryAllByText(NEXT_LINE)).toHaveLength(nextAt ? 1 : 0);
  });

  it('follows once, removes the row and moves focus to the next one', async () => {
    buddies = { people: [makeBuddy(), makeBuddy({ person: socialNora })] };
    let answer!: () => void;
    stub.setRoute('PUT', `/api/social/following/${socialSam.userId}`, () =>
      new Promise((resolve) => {
        answer = () => {
          buddies = { people: [makeBuddy({ person: socialNora })] };
          resolve(ok);
        };
      }),
    );
    const user = userEvent.setup();
    open();
    const follow = await screen.findByRole('button', { name: `Follow ${SAM}` });
    expect(follow).toHaveTextContent('Follow');
    await user.click(follow);
    await user.click(follow);
    answer();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: `Follow ${socialNora.displayName}` })).toHaveFocus(),
    );
    expect(count('PUT', `/api/social/following/${socialSam.userId}`)).toBe(1);
    expect(screen.queryByRole('link', { name: SAM })).not.toBeInTheDocument();
    expect(screen.getByText(`You follow ${SAM}.`)).toHaveAttribute('role', 'status');
  });

  it('shows a refusal in the row and loads again', async () => {
    stub.setRoute('PUT', `/api/social/following/${socialSam.userId}`, {
      status: 409,
      body: { ok: false, code: 'FOLLOW_LIMIT', message: 'Raw server text' },
    });
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: `Follow ${SAM}` }));
    const sam = await row(SAM);
    expect(await sam.findByRole('alert')).toHaveTextContent(
      'You follow 500 people, the most possible. Unfollow someone first.',
    );
    await waitFor(() => expect(count('GET', '/api/social/buddies')).toBeGreaterThan(1));
  });

  it('asks before Not for me, and the last one leaves the place empty', async () => {
    stub.setRoute('DELETE', `/api/social/buddies/${socialSam.userId}`, () => {
      buddies = { people: [], reason: 'none', nextAt: NEXT };
      return ok;
    });
    const user = userEvent.setup();
    open();
    const no = await screen.findByRole('button', { name: `Not for me ${SAM}` });
    expect(no).toHaveTextContent('Not for me');
    await user.click(no);
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        `${SAM} is never suggested to you again. They are not told. This cannot be undone.`,
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(count('DELETE', `/api/social/buddies/${socialSam.userId}`)).toBe(0);
    await user.click(no);
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: "Don't suggest" }),
    );
    expect(await screen.findByText('Nobody to suggest right now.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: SAM })).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-people-panel'));
  });

  it('retries a failed load', async () => {
    let broken = true;
    stub.setRoute('GET', '/api/social/buddies', () =>
      broken
        ? { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Raw server text' } }
        : { status: 200, body: makeBuddies() },
    );
    const user = userEvent.setup();
    open();
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: SAM })).toBeInTheDocument();
  });
});
