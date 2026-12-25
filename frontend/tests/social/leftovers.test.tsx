import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FollowEntry } from '@nexus/contracts';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { fixtureOnboardingWithTopics, fixtureUser } from '../helpers/fixtures';
import {
  fixtureFeedNote,
  makeFollowEntry,
  socialEmptySharing,
  socialMaya,
  socialNora,
  socialSam,
} from '../helpers/social';

const base = (id: string) => ({ id, at: '2026-12-20T10:00:00.000Z', person: socialMaya });
const goals = (id: string, count = 1) => ({ ...base(id), kind: 'goals', count });
const feedPage = (items: unknown[], nextCursor: string | null = null) => ({
  status: 200,
  body: { ok: true, items, nextCursor },
});
const fail = { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Boom' } };
const people = (entries: FollowEntry[]) => ({
  status: 200,
  body: { ok: true, people: entries, nextCursor: null },
});

describe('Spec 046: leftovers', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  const mine = {
    ...fixtureFeedNote,
    contributor: { userId: fixtureUser.id, displayName: fixtureUser.displayName, avatarUrl: null },
  };

  async function takeBack(answer: { status: number; body: unknown }) {
    let items: unknown[] = [{ ...base('n'), kind: 'notes', note: mine, post: null }, goals('g')];
    stub.setRoute('GET', '/api/social/feed', () => feedPage(items));
    stub.setRoute('PUT', `/api/notes/${mine.id}/consent`, () => {
      items = [goals('g')];
      return answer;
    });
    const user = userEvent.setup();
    renderAt('/people');
    await user.click(await screen.findByRole('button', { name: /^Actions for note from/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Take back' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
  }

  it('loads the feed again after a lost answer to Take back, and says so', async () => {
    await takeBack(fail);
    expect(await screen.findByText('You took your words back.')).toHaveAttribute('role', 'status');
  });

  it('announces a take back in the status line', async () => {
    await takeBack({ status: 200, body: { ok: true, publicStatus: 'declined' } });
    expect(await screen.findByText('You took your words back.')).toHaveAttribute('role', 'status');
  });

  async function openSharing() {
    renderAt('/settings');
    const heading = await screen.findByRole('heading', { name: 'What I share' });
    return within(heading.closest('section')!);
  }

  it('keeps the four switches when the suggestions state cannot be loaded', async () => {
    let broken = true;
    stub.setRoute('GET', '/api/social/buddies', () =>
      broken
        ? fail
        : { status: 200, body: { ok: true, buddies: { on: false, reason: 'off', people: [], nextAt: null } } },
    );
    const user = userEvent.setup();
    const section = await openSharing();
    expect(await section.findByRole('alert')).toHaveTextContent('Could not load this.');
    await section.findByRole('switch', { name: 'Ranking among friends' });
    expect(section.getAllByRole('switch')).toHaveLength(5);
    broken = false;
    await user.click(section.getByRole('button', { name: 'Try again' }));
    expect(await section.findByRole('switch', { name: 'Suggest me to others' })).toBeInTheDocument();
  });

  it('keeps the suggestions switch when the four cannot be loaded', async () => {
    stub.setRoute('GET', '/api/social/sharing', fail);
    const section = await openSharing();
    expect(await section.findByRole('alert')).toHaveTextContent('Could not load this.');
    expect(await section.findByRole('switch', { name: 'Suggest me to others' })).toBeInTheDocument();
    await section.findByRole('switch', { name: 'Ranking among friends' });
    expect(section.getAllByRole('switch')).toHaveLength(2);
  });

  it('says that a reload failed, keeps the older items and offers Try again', async () => {
    let broken = false;
    stub.setRoute('GET', '/api/social/feed', () => (broken ? fail : feedPage([goals('1')])));
    const user = userEvent.setup();
    renderAt('/people');
    await screen.findByRole('article');
    broken = true;
    window.dispatchEvent(new Event('focus'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this.');
    expect(screen.getAllByRole('article')).toHaveLength(1);
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('reloads the earlier pages when the focus comes during Load more', async () => {
    let first = [goals('1'), goals('2', 2)];
    let release: (() => void) | null = null;
    stub.setRoute('GET', '/api/social/feed', () => feedPage(first, 'c1'));
    stub.setRoute('GET', '/api/social/feed?before=c1', () => {
      if (release) return feedPage([goals('3', 3)]);
      return new Promise((resolve) => {
        release = () => resolve(feedPage([goals('3', 3)]));
      });
    });
    const user = userEvent.setup();
    renderAt('/people');
    await screen.findAllByRole('article');
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(release).not.toBeNull());
    first = [goals('2', 2)];
    window.dispatchEvent(new Event('focus'));
    release!();
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
    expect(screen.queryByText(/reached 1 goal/)).not.toBeInTheDocument();
  });

  it('loses neither a status nor the focus on two quick unfollows', async () => {
    let entries = [socialMaya, socialSam, socialNora].map((person) => makeFollowEntry(person));
    stub.setRoute('GET', '/api/social/following', () => people(entries));
    const answers: Array<() => void> = [];
    for (const person of [socialMaya, socialSam]) {
      stub.setRoute('DELETE', `/api/social/following/${person.userId}`, () =>
        new Promise((resolve) => {
          answers.push(() => {
            entries = entries.filter((e) => e.person.userId !== person.userId);
            resolve({ status: 200, body: { ok: true } });
          });
        }),
      );
    }
    const user = userEvent.setup();
    renderAt('/people?tab=following');
    await user.click(await screen.findByRole('button', { name: `Unfollow ${socialMaya.displayName}` }));
    await user.click(screen.getByRole('button', { name: `Unfollow ${socialSam.displayName}` }));
    answers[0]();
    expect(
      await screen.findByText(`You don't follow ${socialMaya.displayName} any more.`),
    ).toHaveAttribute('role', 'status');
    answers[1]();
    expect(
      await screen.findByText(`You don't follow ${socialSam.displayName} any more.`),
    ).toHaveAttribute('role', 'status');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: `Unfollow ${socialNora.displayName}` })).toHaveFocus(),
    );
  });

  it('brings #sharing into view again once the sections above have loaded', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    let release: (() => void) | null = null;
    stub.setRoute('GET', '/api/users/onboarding', () =>
      new Promise((resolve) => {
        release = () => resolve({ status: 200, body: fixtureOnboardingWithTopics });
      }),
    );
    renderAt('/settings#sharing');
    await screen.findByRole('switch', { name: 'Study sessions' });
    await waitFor(() => expect(release).not.toBeNull());
    const before = scroll.mock.calls.length;
    release!();
    await waitFor(() => expect(scroll.mock.calls.length).toBeGreaterThan(before));
  });

  it('writes the since date like the other dates of the section', async () => {
    stub.setRoute('GET', '/api/social/following', () => people([makeFollowEntry(socialMaya)]));
    stub.setRoute('GET', '/api/social/sharing', {
      status: 200,
      body: { ok: true, sharing: socialEmptySharing },
    });
    renderAt('/people?tab=following');
    const since = makeFollowEntry(socialMaya).since;
    const date = new Date(since).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    expect(await screen.findByText(`since ${date}`)).toBeInTheDocument();
  });
});
