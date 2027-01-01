import { act, cleanup, screen, waitFor } from '@testing-library/react';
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

it.each([[false, false], [true, false], [false, true], [true, true]])(
  'shows the Helpful control according to canMark=%s and isMarked=%s', async (canMark, isMarked) => {
    stub.setRoute('GET', api, reply(makePost({ canMark, isMarked, helpfulCount: 1 })));
    renderAt(path);
    expect(await screen.findByText('Marked helpful by 1 person')).toBeInTheDocument();
    const helpful = screen.queryByRole('button', { name: 'Helpful' });
    if (canMark || isMarked) expect(helpful).toHaveAttribute('aria-pressed', String(isMarked));
    else expect(helpful).not.toBeInTheDocument();
  },
);

it('uses the server mark and ignores an older response after two clicks', async () => {
  const user = userEvent.setup();
  let resolveOld!: (value: ReturnType<typeof reply>) => void;
  let resolveMark!: (value: { body: unknown }) => void;
  const old = new Promise<ReturnType<typeof reply>>((resolve) => { resolveOld = resolve; });
  const mark = new Promise<{ body: unknown }>((resolve) => { resolveMark = resolve; });
  stub.setRoute('GET', api, reply(), () => old, reply(makePost({ isMarked: true })));
  stub.setRoute('PUT', `${api}/helpful`, () => mark);
  renderAt(path);
  const helpful = await screen.findByRole('button', { name: 'Helpful' });
  await act(async () => window.dispatchEvent(new Event('focus')));
  await user.dblClick(helpful);
  expect(helpful).toHaveAttribute('aria-pressed', 'false');
  expect(stub.calls.filter((call) => call.path === `${api}/helpful`)).toHaveLength(1);
  await act(async () => resolveMark({ body: { ok: true, isMarked: true, isCounted: false, helpfulCount: 0 } }));
  expect(await screen.findByText('Thanks. Your account is less than 7 days old, so this mark is not counted.')).toBeInTheDocument();
  await act(async () => resolveOld(reply()));
  expect(screen.getByRole('button', { name: 'Helpful' })).toHaveAttribute('aria-pressed', 'true');
});

it.each([
  ['INVALID_TARGET', 403, "You can't mark this post."],
  ['RATE_LIMITED', 429, 'You marked 30 posts in 24 hours. Try again later.'],
] as const)('reloads a refused %s mark', async (code, status, message) => {
  const user = userEvent.setup();
  stub.setRoute('GET', api, reply(), reply(makePost({ canMark: false })));
  stub.setRoute('PUT', `${api}/helpful`, { status, body: { ok: false, code, message: 'opaque' } });
  renderAt(path);
  await user.click(await screen.findByRole('button', { name: 'Helpful' }));
  expect(await screen.findByText(message)).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Helpful' })).not.toBeInTheDocument());
  expect(stub.calls.filter((call) => call.path === api)).toHaveLength(2);
});

it('reports a covered post without showing the body in the report dialog', async () => {
  stub.setRoute('GET', api, reply(makePost({ isCovered: true })));
  stub.setRoute('POST', '/api/reports', { body: { ok: true } });
  const user = userEvent.setup();
  renderAt(path);
  await user.click(await screen.findByRole('button', { name: 'Options for this post' }));
  await user.click(screen.getByRole('menuitem', { name: 'Report' }));
  expect(await screen.findByRole('dialog', { name: 'Report this post' })).not.toHaveTextContent(makePost().body);
  await user.click(screen.getByRole('radio', { name: 'Spam' }));
  await user.click(screen.getByRole('button', { name: 'Send report' }));
  expect(await screen.findByText('Thanks. Your report was sent.')).toBeInTheDocument();
  expect(stub.calls.find((call) => call.path === '/api/reports')?.jsonBody).toEqual({ postId, reason: 'Spam' });
});

it('lets the author edit or confirm deletion, then focuses the Mine list', async () => {
  stub.setRoute('GET', api, reply(makePost({ notes: [makeNote()] })));
  stub.setRoute('DELETE', api, { body: { ok: true } });
  stub.setRoute('GET', '/api/posts?mine=true', { body: { ok: true, posts: [], nextCursor: null } });
  const user = userEvent.setup();
  renderAt(path);
  await user.click(await screen.findByRole('button', { name: 'Options for this post' }));
  expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: 'Report' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('menuitem', { name: 'Delete post' }));
  expect(await screen.findByText('This erases the post and its helpful marks. Your notes stay in My notes, but the quotes are no longer public.')).toBeInTheDocument();
  expect(stub.calls.some((call) => call.method === 'DELETE')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Delete post' }));
  expect(await screen.findByText('Post deleted.')).toBeInTheDocument();
  expect(window.location.pathname + window.location.search).toBe('/posts?mine=true');
  expect(screen.getByRole('region', { name: 'Posts' })).toHaveFocus();
});

it('keeps the reason a take back was refused after the quote is gone', async () => {
  const quote = makeNote({ contributor: makeNote().pinnedBy });
  stub.setRoute('GET', api, reply(makePost({ quotes: [quote] })), reply(makePost()));
  stub.setRoute('PUT', `/api/notes/${quote.id}/consent`, { status: 404, body: { ok: false, code: 'NOTE_NOT_FOUND' } });
  const user = userEvent.setup();
  renderAt(path);
  await user.click(await screen.findByRole('button', { name: /Actions for note/ }));
  await user.click(screen.getByRole('menuitem', { name: 'Take back' }));
  await waitFor(() => expect(screen.queryByText(quote.body)).not.toBeInTheDocument());
  expect(screen.getByRole('alert')).toHaveTextContent('no longer there');
});
