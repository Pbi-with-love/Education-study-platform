import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FollowEntry } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { makeFollowEntry, socialMaya, socialNora, socialSam } from '../helpers/social';

const ok = (extra: object = {}) => ({ status: 200, body: { ok: true, ...extra } });
const page = (people: FollowEntry[], nextCursor: string | null = null) => ok({ people, nextCursor });
const fail = { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Raw server text' } };
const many = Array.from({ length: 45 }, (_, i) =>
  makeFollowEntry({ userId: `p-${i}`, username: `p${i}`, displayName: `Person ${i}`, avatarUrl: null }),
);

describe('Spec 046: Following and Followers', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  const serve = (path: string, people: () => FollowEntry[]) =>
    stub.setRoute('GET', path, () => page(people()));
  const count = (method: string, path: string) =>
    stub.calls.filter((c) => c.method === method && c.path === path).length;

  it('has five tabs in the URL, Feed first', async () => {
    const user = userEvent.setup();
    renderAt('/people');
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Feed', 'Suggested', 'Following', 'Followers', 'Ranking']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: 'Followers' }));
    expect(window.location.search).toBe('?tab=followers');
  });

  it('has one Community entry in the Sidebar and one button on Profile, not in the bottom bar', async () => {
    const user = userEvent.setup();
    renderAt('/profile');
    const primary = await screen.findByRole('navigation', { name: 'Primary navigation' });
    const mobile = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(within(mobile).queryByRole('button', { name: 'Community' })).not.toBeInTheDocument();
    const onProfile = within(screen.getByRole('main')).getByRole('button', { name: 'Community' });
    await user.click(onProfile);
    expect(window.location.pathname).toBe('/people');
    expect(within(primary).getByRole('button', { name: 'Community' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows people with username and since date, and one empty text each', async () => {
    serve('/api/social/following', () => [makeFollowEntry(socialMaya)]);
    renderAt('/people?tab=following');
    const link = await screen.findByRole('link', { name: socialMaya.displayName });
    expect(link).toHaveAttribute('href', `/people/${socialMaya.userId}`);
    const row = within(link.closest('li')!);
    expect(row.getByText(`@${socialMaya.username}`)).toBeInTheDocument();
    expect(row.getByText(/^since /)).toBeInTheDocument();
    expect(
      row.getByRole('button', { name: `Unfollow ${socialMaya.displayName}` }),
    ).toHaveTextContent('Unfollow');
  });

  it('says it follows nobody', async () => {
    renderAt('/people?tab=following');
    expect(await screen.findByText('You follow nobody yet.')).toBeInTheDocument();
  });

  it('says nobody follows, and how that could change while I share nothing', async () => {
    renderAt('/people?tab=followers');
    expect(await screen.findByText('Nobody follows you yet.')).toBeInTheDocument();
    expect(
      await screen.findByText('People can follow you once you share something.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'What I share' })).toHaveAttribute(
      'href',
      '/settings#sharing',
    );
    expect(
      screen.getByText('Only you see this list. Nexus does not notify you about new followers.'),
    ).toBeInTheDocument();
    expect(screen.queryByText("People who can't follow you")).not.toBeInTheDocument();
  });

  it('leaves that hint out while I share something', async () => {
    stub.setRoute('GET', '/api/social/sharing', ok({
      sharing: { sessions: true, goals: false, achievements: false, notes: false },
    }));
    renderAt('/people?tab=followers');
    await screen.findByText('Nobody follows you yet.');
    await waitFor(() => expect(count('GET', '/api/social/sharing')).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 0));
    expect(
      screen.queryByText('People can follow you once you share something.'),
    ).not.toBeInTheDocument();
  });

  it('pages 45 people, passing the cursor on as it came', async () => {
    stub.setRoute('GET', '/api/social/following', () => page(many.slice(0, 20), 'c 1'));
    stub.setRoute('GET', '/api/social/following?before=c%201', () => page(many.slice(20, 40), 'c2'));
    stub.setRoute('GET', '/api/social/following?before=c2', () => page(many.slice(40)));
    const user = userEvent.setup();
    renderAt('/people?tab=following');
    await screen.findByRole('link', { name: 'Person 0' });
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('link', { name: 'Person 20' });
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('link', { name: 'Person 44' });
    expect(screen.getAllByRole('listitem')).toHaveLength(45);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('unfollows at once, sends one request, moves focus on and says what happened', async () => {
    let people = [makeFollowEntry(socialMaya), makeFollowEntry(socialSam)];
    serve('/api/social/following', () => people);
    let answer!: () => void;
    stub.setRoute('DELETE', `/api/social/following/${socialMaya.userId}`, () =>
      new Promise((resolve) => {
        answer = () => {
          people = [makeFollowEntry(socialSam)];
          resolve(ok());
        };
      }),
    );
    const user = userEvent.setup();
    renderAt('/people?tab=following');
    const unfollow = await screen.findByRole('button', { name: `Unfollow ${socialMaya.displayName}` });
    await user.click(unfollow);
    await user.click(unfollow);
    expect(count('DELETE', `/api/social/following/${socialMaya.userId}`)).toBe(1);
    expect(screen.getByRole('link', { name: socialMaya.displayName })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    answer();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: `Unfollow ${socialSam.displayName}` })).toHaveFocus(),
    );
    expect(screen.queryByRole('link', { name: socialMaya.displayName })).not.toBeInTheDocument();
    expect(
      screen.getByText(`You don't follow ${socialMaya.displayName} any more.`),
    ).toHaveAttribute('role', 'status');
  });

  it('moves focus to the panel after the last row, and an older load does not bring it back', async () => {
    let people = [makeFollowEntry(socialMaya)];
    let hold = false;
    let release: (() => void) | null = null;
    stub.setRoute('GET', '/api/social/following', () => {
      const answer = page(people);
      if (!hold) return answer;
      hold = false;
      return new Promise((resolve) => {
        release = () => resolve(answer);
      });
    });
    stub.setRoute('DELETE', `/api/social/following/${socialMaya.userId}`, () => {
      people = [];
      return ok();
    });
    const user = userEvent.setup();
    renderAt('/people?tab=following');
    const unfollow = await screen.findByRole('button', { name: `Unfollow ${socialMaya.displayName}` });
    hold = true;
    window.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(release).not.toBeNull());
    await user.click(unfollow);
    expect(await screen.findByText('You follow nobody yet.')).toBeInTheDocument();
    release!();
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole('link', { name: socialMaya.displayName })).not.toBeInTheDocument();
    expect(document.activeElement).toHaveAttribute('data-people-panel');
  });

  it('asks before removing a follower, lists them below and allows again', async () => {
    let followers = [makeFollowEntry(socialMaya), makeFollowEntry(socialSam)];
    let removed = [makeFollowEntry(socialNora)];
    serve('/api/social/followers', () => followers);
    serve('/api/social/removed', () => removed);
    stub.setRoute('DELETE', `/api/social/followers/${socialMaya.userId}`, () => {
      followers = [makeFollowEntry(socialSam)];
      removed = [makeFollowEntry(socialMaya), ...removed];
      return ok();
    });
    stub.setRoute('DELETE', `/api/social/removed/${socialNora.userId}`, () => {
      removed = removed.filter((e) => e.person.userId !== socialNora.userId);
      return ok();
    });
    const user = userEvent.setup();
    renderAt('/people?tab=followers');
    expect(await screen.findByRole('heading', { name: "People who can't follow you" })).toBeInTheDocument();

    const remove = await screen.findByRole('button', { name: `Remove ${socialMaya.displayName}` });
    expect(remove).toHaveTextContent('Remove');
    await user.click(remove);
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        `${socialMaya.displayName} can't follow you until you allow it again, and no longer gets what you share in their feed. They are not told. Public notes and posts stay readable for everyone.`,
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(remove).toHaveFocus());

    await user.click(remove);
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: `Remove ${socialSam.displayName}` })).toHaveFocus(),
    );
    expect(screen.getByText(`You don't let ${socialMaya.displayName} follow you.`)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: `Allow again ${socialNora.displayName}` }));
    expect(
      await screen.findByText("They may follow you again, but don't yet."),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: socialNora.displayName })).not.toBeInTheDocument(),
    );
  });

  it('keeps one list when the other fails, and retries', async () => {
    serve('/api/social/followers', () => [makeFollowEntry(socialSam)]);
    let broken = true;
    stub.setRoute('GET', '/api/social/removed', () => (broken ? fail : page([makeFollowEntry(socialNora)])));
    const user = userEvent.setup();
    renderAt('/people?tab=followers');
    expect(await screen.findByRole('link', { name: socialSam.displayName })).toBeInTheDocument();
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    expect(screen.queryByText('Raw server text')).not.toBeInTheDocument();
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: socialNora.displayName })).toBeInTheDocument();
  });

  it('shows why a row action failed and loads again', async () => {
    serve('/api/social/following', () => [makeFollowEntry(socialMaya)]);
    stub.setRoute('DELETE', `/api/social/following/${socialMaya.userId}`, fail);
    const user = userEvent.setup();
    renderAt('/people?tab=following');
    await user.click(
      await screen.findByRole('button', { name: `Unfollow ${socialMaya.displayName}` }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/Something went wrong/);
    await waitFor(() => expect(count('GET', '/api/social/following')).toBeGreaterThan(1));
    expect(screen.getByRole('link', { name: socialMaya.displayName })).toBeInTheDocument();
  });
});
