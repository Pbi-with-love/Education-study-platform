import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import type { SocialFeedItem } from '../../src/features/social';
import { installAppStub, renderAt } from '../helpers/app';
import { fixtureUser } from '../helpers/fixtures';
import { fixtureFeedNote, socialMaya } from '../helpers/social';

const NAME = socialMaya.displayName;
const base = (id: string) => ({ id, at: '2026-12-20T10:00:00.000Z', person: socialMaya });
const goals = (id: string, count = 1): SocialFeedItem => ({ ...base(id), kind: 'goals', count });
const post = (id: string, over: Partial<{ title: string; excerpt: string; isCovered: boolean }> = {}): SocialFeedItem => ({
  ...base(id),
  kind: 'notes',
  note: null,
  post: {
    id: `post-${id}`,
    title: 'Union find',
    excerpt: 'Path compression.',
    author: socialMaya,
    publishedAt: '2026-12-20T10:00:00.000Z',
    editedAt: null,
    helpfulCount: 0,
    isCovered: false,
    ...over,
  },
});
const ok = (items: unknown[], nextCursor: string | null = null) => ({
  status: 200,
  body: { ok: true, items, nextCursor },
});
const fail = { status: 500, body: { ok: false, code: 'INTERNAL', message: 'Raw server text' } };
const EMPTY =
  'Nothing here yet. What the people you follow share shows up here. Open a name in a room, a group or a public note to follow someone.';

describe('Spec 046: the study feed', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    stub = installAppStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  const feed = (items: unknown[], cursor: string | null = null) =>
    stub.setRoute('GET', '/api/social/feed', () => ok(items, cursor));
  const rows = async () => {
    await screen.findAllByRole('article');
    return screen.getAllByRole('article');
  };

  it('shows every kind with its text, and leaves an unknown one out', async () => {
    feed([
      { ...base('s'), kind: 'sessions', studyMinutes: 52, focusMinutes: 25, topic: { id: 't', name: 'Graphs' } },
      { ...base('s0'), kind: 'sessions', studyMinutes: 52, focusMinutes: 0, topic: null },
      goals('g1'),
      goals('g3', 3),
      { ...base('a'), kind: 'achievements', code: 'x', name: 'Night owl', rarity: 'rare' },
      { ...base('n'), kind: 'notes', note: fixtureFeedNote, post: null },
      post('p'),
      { ...base('u'), kind: 'holiday', note: 'Do not show me' },
    ]);
    renderAt('/people');
    const items = await rows();
    expect(items).toHaveLength(7);
    const text = items.map((item) => item.textContent);
    expect(text[0]).toContain(`${NAME} studied for 52 min, 25 min of it focused.`);
    expect(text[0]).toContain('Topic: Graphs');
    expect(text[1]).toContain(`${NAME} studied for 52 min.`);
    expect(text[1]).not.toContain('Topic:');
    expect(text[2]).toContain(`${NAME} reached 1 goal in a session.`);
    expect(text[3]).toContain(`${NAME} reached 3 goals in a session.`);
    expect(text[4]).toContain(`${NAME} earned Night owl.`);
    expect(within(items[4]).getByText('rare')).toBeInTheDocument();
    expect(text[5]).toContain(`${NAME} pinned a note.`);
    expect(text[5]).toContain(fixtureFeedNote.body);
    expect(text[6]).toContain(`${NAME} published a post.`);
    expect(text[6]).toContain('Union find');
    expect(text[6]).toContain('Path compression.');
    expect(screen.queryByText(/Do not show me/)).not.toBeInTheDocument();
    const time = items[0].querySelector('time');
    expect(time).toHaveAttribute('dateTime', '2026-12-20T10:00:00.000Z');
    expect(time?.getAttribute('title')).toBeTruthy();
    expect(within(items[0]).getByRole('link', { name: NAME })).toHaveAttribute(
      'href',
      `/people/${socialMaya.userId}`,
    );
  });

  it('keeps a title as text, and ends a 300 character excerpt with dots', async () => {
    feed([post('p', { title: '<b>bold</b>', excerpt: 'x'.repeat(300) })]);
    renderAt('/people');
    expect(await screen.findByRole('link', { name: '<b>bold</b>' })).toHaveAttribute('href', '/posts/post-p');
    expect(screen.getByRole('main').querySelector('b')).toBeNull();
    expect(screen.getByText(`${'x'.repeat(300)}...`)).toBeInTheDocument();
  });

  it('keeps a covered post out of the page until Show anyway', async () => {
    feed([post('p', { title: 'Hidden title', excerpt: 'Hidden words', isCovered: true })]);
    const user = userEvent.setup();
    renderAt('/people');
    expect(await screen.findByText('Reported by several people.')).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/Hidden (title|words)/);
    await user.click(screen.getByRole('button', { name: 'Show anyway' }));
    expect(screen.getByRole('link', { name: 'Hidden title' })).toHaveAttribute('href', '/posts/post-p');
    expect(screen.getByText('Hidden words')).toBeInTheDocument();
  });

  it('says one thing when empty', async () => {
    renderAt('/people');
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
  });

  it('pages without repeating an id', async () => {
    stub.setRoute('GET', '/api/social/feed', () => ok([goals('1'), goals('2', 2)], 'c1'));
    stub.setRoute('GET', '/api/social/feed?before=c1', () => ok([goals('2', 2), goals('3', 3)]));
    const user = userEvent.setup();
    renderAt('/people');
    await rows();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3));
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('loads again on focus, so an item that was taken back goes', async () => {
    let items = [goals('1'), goals('2', 2)];
    stub.setRoute('GET', '/api/social/feed', () => ok(items));
    renderAt('/people');
    await rows();
    items = [goals('2', 2)];
    window.dispatchEvent(new Event('focus'));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
  });

  it('retries a failed first page', async () => {
    let broken = true;
    stub.setRoute('GET', '/api/social/feed', () => (broken ? fail : ok([goals('1')])));
    const user = userEvent.setup();
    renderAt('/people');
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    expect(screen.queryByText('Raw server text')).not.toBeInTheDocument();
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await rows()).toHaveLength(1);
  });

  it('keeps the first page when the second fails', async () => {
    let broken = true;
    stub.setRoute('GET', '/api/social/feed', () => ok([goals('1')], 'c1'));
    stub.setRoute('GET', '/api/social/feed?before=c1', () => (broken ? fail : ok([goals('2', 2)])));
    const user = userEvent.setup();
    renderAt('/people');
    await rows();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Could not load this.')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    broken = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
  });

  it('offers Report on a note of another person', async () => {
    feed([{ ...base('n'), kind: 'notes', note: fixtureFeedNote, post: null }]);
    const user = userEvent.setup();
    renderAt('/people');
    await rows();
    await user.click(screen.getByRole('button', { name: /^Actions for note from/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Report' }));
    expect(await screen.findByRole('dialog', { name: 'Report this note' })).toBeInTheDocument();
  });

  it('takes my own words back, and the item goes', async () => {
    const mine = {
      ...fixtureFeedNote,
      contributor: { userId: fixtureUser.id, displayName: fixtureUser.displayName, avatarUrl: null },
    };
    let items: unknown[] = [{ ...base('n'), kind: 'notes', note: mine, post: null }];
    stub.setRoute('GET', '/api/social/feed', () => ok(items));
    stub.setRoute('PUT', `/api/notes/${mine.id}/consent`, () => {
      items = [];
      return { status: 200, body: { ok: true, publicStatus: 'declined' } };
    });
    const user = userEvent.setup();
    renderAt('/people');
    await rows();
    await user.click(screen.getByRole('button', { name: /^Actions for note from/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Take back' }));
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toHaveAttribute('data-people-panel'));
  });
});
