import { act, cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installAppStub, renderAt } from '../helpers/app';
import { makeNote, makePost, postId } from '../helpers/posts';
import { disconnectSocket } from '../../src/lib/socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
let stub: ReturnType<typeof installAppStub>;
const path = `/posts/${postId}`;
const api = `/api${path}`;
const reply = (post = makePost()) => ({ body: { ok: true, post } });
const gone = { status: 404, body: { ok: false, code: 'POST_NOT_FOUND' } };

beforeEach(() => {
  pool.reset();
  stub = installAppStub();
});
afterEach(() => {
  cleanup();
  disconnectSocket();
  stub.restore();
});

it('renders plain text and leaves no mention of quotes for readers when none are published', async () => {
  const post = makePost({ title: '<script>hi</script>', body: '**bold**\njavascript: <img onerror=alert(1)>' });
  stub.setRoute('GET', api, reply(post));
  const { container } = renderAt(path);
  expect(await screen.findByRole('heading', { name: post.title })).toBeInTheDocument();
  expect(screen.getByText('**bold** javascript: <img onerror=alert(1)>')).toBeInTheDocument();
  expect(container.querySelector('script, [onerror]')).toBeNull();
  expect(screen.getByRole('main').innerHTML).not.toMatch(/quote/i);
});

it('keeps covered text and quotes out of the DOM until Show anyway', async () => {
  const note = makeNote();
  const post = makePost({ isCovered: true, title: 'Covered title', body: 'Covered body', quotes: [note] });
  stub.setRoute('GET', api, reply(post));
  const user = userEvent.setup();
  renderAt(path);
  const show = await screen.findByRole('button', { name: 'Show anyway' });
  for (const text of [post.title, post.body, note.body]) expect(screen.queryByText(text)).not.toBeInTheDocument();
  await user.click(show);
  expect(screen.getByRole('heading', { name: 'Quotes' })).toBeInTheDocument();
  expect(screen.getByText(note.body)).toBeInTheDocument();
  expect(screen.queryByText('Pinned by')).not.toBeInTheDocument();
});

it('shows attached notes to the author even when they are private', async () => {
  const note = makeNote({ publicStatus: 'asked' });
  stub.setRoute('GET', api, reply(makePost({ notes: [note] })));
  renderAt(path);
  expect(await screen.findByRole('heading', { name: 'Notes in this post' })).toBeInTheDocument();
  expect(screen.getByText(`Waiting for ${note.contributor.displayName} to agree. Readers don't see this yet.`)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Actions for note/ })).not.toBeInTheDocument();
});

it('replaces cached text with not found on focus', async () => {
  stub.setRoute('GET', api, reply(), gone);
  renderAt(path);
  await screen.findByRole('heading', { name: makePost().title });
  await act(async () => window.dispatchEvent(new Event('focus')));
  expect(await screen.findByText('We could not find this post.')).toBeInTheDocument();
  expect(screen.queryByText(makePost().title)).not.toBeInTheDocument();
});

it('rejects a malformed id without requesting it', async () => {
  renderAt('/posts/not-a-post');
  expect(await screen.findByText('We could not find this post.')).toBeInTheDocument();
  expect(stub.calls.some((call) => call.path === '/api/posts/not-a-post')).toBe(false);
});
