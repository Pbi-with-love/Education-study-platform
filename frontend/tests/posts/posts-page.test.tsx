import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installAppStub, renderAt } from '../helpers/app';
import { makePostCard, postId } from '../helpers/posts';
import { disconnectSocket } from '../../src/lib/socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
let stub: ReturnType<typeof installAppStub>;
const list = '/api/posts';
const notable = '/api/posts/notable';
const reply = (posts: ReturnType<typeof makePostCard>[], nextCursor: string | null = null) =>
  ({ body: { ok: true, posts, nextCursor } });

beforeEach(() => {
  pool.reset();
  stub = installAppStub();
  stub.setRoute('GET', list, reply([]));
  stub.setRoute('GET', notable, reply([]));
});
afterEach(() => {
  cleanup();
  disconnectSocket();
  stub.restore();
});

it('shows notable posts and lets people switch to their own posts', async () => {
  const featured = makePostCard({ title: 'Featured post', helpfulCount: 7 });
  stub.setRoute('GET', notable, reply([featured]));
  stub.setRoute('GET', `${list}?mine=true`, reply([]));
  const user = userEvent.setup();
  renderAt('/posts');
  expect(await screen.findByRole('heading', { name: 'Notable this week' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Featured post' })).toHaveAttribute('href', `/posts/${postId}`);
  expect(screen.getByText('Marked helpful by 7 people')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Write a post' })).toHaveAttribute('href', '/posts/new');
  const nav = screen.getByRole('navigation', { name: 'Community' });
  expect(within(nav).getByRole('link', { name: 'Posts' })).toHaveAttribute('aria-current', 'page');
  await user.click(screen.getByRole('tab', { name: 'Mine' }));
  expect(await screen.findByText('You have not written a post yet.')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Notable this week' })).not.toBeInTheDocument();
  expect(window.location.search).toBe('?mine=true');
});

it('states when no notable or newest posts exist', async () => {
  renderAt('/posts');
  expect(await screen.findByText('No post is notable this week. It takes 5 people who mark it as helpful within 7 days.')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Notable this week' })).not.toBeInTheDocument();
  expect(screen.getByText('No posts yet. Pin messages that helped you, then write a post around them.')).toBeInTheDocument();
});

it('paginates without showing duplicates and keeps Newest when Notable fails', async () => {
  const first = makePostCard({ title: 'First post', helpfulCount: 1 });
  const second = makePostCard({ title: 'Secret post', id: 'second-post', isCovered: true });
  stub.setRoute('GET', list, reply([first], 'cursor'));
  stub.setRoute('GET', `${list}?before=cursor`, reply([first, second]));
  stub.setRoute('GET', notable, { status: 500, body: { ok: false, code: 'INTERNAL' } });
  const user = userEvent.setup();
  renderAt('/posts');
  await user.click(await screen.findByRole('button', { name: 'Load more' }));
  expect(await screen.findByText('Reported by several people.')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Secret post' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'First post' })).toHaveLength(1);
  expect(screen.getByText('Marked helpful by 1 person')).toBeInTheDocument();
});
