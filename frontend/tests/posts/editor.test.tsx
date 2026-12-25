import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installAppStub, renderAt } from '../helpers/app';
import { makeNote, makePost, noteId, postId } from '../helpers/posts';
import { disconnectSocket } from '../../src/lib/socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
let stub: ReturnType<typeof installAppStub>;
beforeEach(() => {
  window.sessionStorage.clear();
  pool.reset();
  stub = installAppStub();
  stub.setRoute('GET', '/api/notes', { body: { ok: true, notes: [makeNote()], hasMore: false } });
});
afterEach(() => {
  cleanup();
  disconnectSocket();
  stub.restore();
});
async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), 'My title');
  await user.type(screen.getByRole('textbox', { name: 'Text' }), 'My words');
}
const posted = () => stub.calls.filter((call) => call.method === 'POST' && call.path === '/api/posts');

it('publishes the chosen note once and opens the server answer', async () => {
  const post = makePost({ title: 'The server title', notes: [makeNote({ publicStatus: 'asked' })] });
  stub.setRoute('POST', '/api/posts', { body: { ok: true, post } });
  stub.setRoute('GET', `/api/posts/${postId}`, { body: { ok: true, post } });
  const user = userEvent.setup();
  renderAt('/posts/new');
  await fill(user);
  await user.click(await screen.findByRole('checkbox', { name: /Check the direction first/ }));
  await user.dblClick(screen.getByRole('button', { name: 'Publish' }));
  expect(await screen.findByRole('heading', { name: post.title })).toBeInTheDocument();
  expect(await screen.findByText('Published. 1 person was asked.')).toBeInTheDocument();
  expect(posted().map((call) => call.jsonBody)).toEqual([{ title: 'My title', body: 'My words', noteIds: [noteId] }]);
});

it.each([
  ['INVALID_STATE', 409, "One of these notes can't be used: the person said no or deleted their account, or the note is already in another post. Nothing was published."],
  ['NOTE_NOT_FOUND', 404, 'One of these notes is no longer there. Nothing was published.'],
  ['RATE_LIMITED', 429, 'You published 5 posts in 24 hours. Try again later.'],
] as const)('keeps entered text and the selected note on %s', async (code, status, message) => {
  stub.setRoute('POST', '/api/posts', { status, body: { ok: false, code, message: 'opaque' } });
  const user = userEvent.setup();
  renderAt(`/posts/new?note=${noteId}`);
  await fill(user);
  await user.click(await screen.findByRole('button', { name: 'Publish' }));
  expect(await screen.findByText(message)).toHaveFocus();
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('My title');
  expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('My words');
  expect(screen.getByRole('checkbox')).toBeChecked();
  await waitFor(() => expect(stub.calls.filter((call) => call.path === '/api/notes')).toHaveLength(2));
});

it('looks for a selected note on page three', async () => {
  const first = makeNote({ id: 'first', body: 'First note' });
  const second = makeNote({ id: 'second', body: 'Second note' });
  stub.setRoute('GET', '/api/notes', { body: { ok: true, notes: [first], hasMore: true } });
  stub.setRoute('GET', '/api/notes?before=first', { body: { ok: true, notes: [second], hasMore: true } });
  stub.setRoute('GET', '/api/notes?before=second', { body: { ok: true, notes: [makeNote()], hasMore: false } });
  renderAt(`/posts/new?note=${noteId}`);
  expect(await screen.findByRole('checkbox', { name: /Check the direction first/ })).toBeChecked();
  expect(stub.calls.some((call) => call.path === '/api/notes?before=second')).toBe(true);
});

it.each([false, true])('handles an absent note and a failed lookup (%s)', async (failed) => {
  const first = makeNote({ id: 'first', body: 'First note' });
  stub.setRoute('GET', '/api/notes', { body: { ok: true, notes: [first], hasMore: true } });
  stub.setRoute('GET', '/api/notes?before=first', failed
    ? { status: 500, body: { ok: false, code: 'INTERNAL' } }
    : { body: { ok: true, notes: [], hasMore: false } });
  renderAt(`/posts/new?note=${noteId}`);
  if (failed) expect(await screen.findByRole('button', { name: 'Try again' })).toBeEnabled();
  else expect(await screen.findByText('1 note is no longer there.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
});

it('sends trimmed changed fields, warns for an agreed note kept, and never resets an in-progress edit on focus', async () => {
  const note = makeNote({ publicStatus: 'agreed' });
  const post = makePost({ title: 'First title', notes: [note] });
  const response = makePost({ title: 'Edited title', notes: [{ ...note, publicStatus: 'asked' }] });
  const api = `/api/posts/${postId}`;
  stub.setRoute('GET', api, { body: { ok: true, post } }, { body: { ok: true, post: { ...post, title: 'Concurrent title' } } }, { body: { ok: true, post: response } });
  stub.setRoute('PATCH', api, { body: { ok: true, post: response } });
  const user = userEvent.setup();
  renderAt(`/posts/${postId}/edit`);
  const title = await screen.findByRole('textbox', { name: 'Title' });
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await user.clear(title);
  await user.type(title, '  Edited title  ');
  expect(screen.getByText(`${note.contributor.displayName} will be asked again. Their words are hidden from the post until they agree.`)).toBeInTheDocument();
  window.dispatchEvent(new Event('focus'));
  await waitFor(() => expect(stub.calls.filter((call) => call.path === api && call.method === 'GET')).toHaveLength(2));
  expect(title).toHaveValue('  Edited title  ');
  await user.click(screen.getByRole('button', { name: 'Save and ask again' }));
  expect(await screen.findByText('Saved.')).toBeInTheDocument();
  expect(stub.calls.find((call) => call.method === 'PATCH')?.jsonBody).toEqual({ title: 'Edited title' });
  expect(window.location.pathname).toBe(`/posts/${postId}`);
});

it('can save text without a noteIds field after all attached notes disappear', async () => {
  const user = userEvent.setup();
  const api = `/api/posts/${postId}`;
  const post = makePost({ notes: [] });
  stub.setRoute('GET', api, { body: { ok: true, post } });
  stub.setRoute('PATCH', api, { body: { ok: true, post: { ...post, body: 'Edited' } } });
  stub.setRoute('GET', '/api/notes', { body: { ok: true, notes: [], hasMore: false } });
  renderAt(`/posts/${postId}/edit`);
  const body = await screen.findByRole('textbox', { name: 'Text' });
  await user.clear(body);
  await user.type(body, 'Edited');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Saved.')).toBeInTheDocument();
  expect(stub.calls.find((call) => call.method === 'PATCH')?.jsonBody).toEqual({ body: 'Edited' });
});

it("refuses to open someone else's editor", async () => {
  stub.setRoute('GET', `/api/posts/${postId}`, { body: { ok: true, post: makePost() } });
  renderAt(`/posts/${postId}/edit`);
  expect(await screen.findByText('Only its author can edit this post.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open post' })).toHaveAttribute('href', `/posts/${postId}`);
  expect(screen.queryByRole('textbox', { name: 'Title' })).not.toBeInTheDocument();
});
