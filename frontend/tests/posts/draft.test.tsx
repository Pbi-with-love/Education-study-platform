import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installAppStub, renderAt } from '../helpers/app';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';
import { makeNote, makePost, noteId, postId } from '../helpers/posts';
import { disconnectSocket } from '../../src/lib/socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
let stub: ReturnType<typeof installAppStub>;
const secret = 'My unsaved draft';
const draftInStorage = () => Object.values(window.sessionStorage).some((value) => value.includes(secret));
beforeEach(() => {
  pool.reset();
  window.sessionStorage.clear();
  stub = installAppStub();
  stub.setRoute('GET', '/api/notes', { body: { ok: true, notes: [makeNote()], hasMore: false } });
});
afterEach(() => {
  cleanup();
  disconnectSocket();
  stub.restore();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});
async function enterDraft(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByRole('textbox', { name: 'Title' }), secret);
  await user.type(screen.getByRole('textbox', { name: 'Text' }), 'My draft text');
  await user.click(await screen.findByRole('checkbox', { name: /Check the direction first/ }));
}

it('restores text and choices, adds a URL note once, and discards with focus', async () => {
  const user = userEvent.setup();
  renderAt('/posts/new');
  await enterDraft(user);
  expect(draftInStorage()).toBe(true);
  expect(Object.values(window.sessionStorage).join('')).not.toContain(makeNote().body);
  cleanup();

  renderAt(`/posts/new?note=${noteId}`);
  expect(await screen.findByText('We kept your unsaved text.')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue(secret);
  expect(screen.getByRole('textbox', { name: 'Text' })).toHaveValue('My draft text');
  expect(await screen.findByRole('checkbox', { name: /Check the direction first/ })).toBeChecked();
  expect(screen.getByText('1 of 10')).toBeInTheDocument();
  expect(window.location.search).toBe('');
  await user.click(screen.getByRole('button', { name: 'Discard' }));
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveFocus();
  expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('');
  expect(draftInStorage()).toBe(false);
});

it('keeps a draft during session expiry and never opens it for a different user', async () => {
  const user = userEvent.setup();
  renderAt('/posts/new');
  await enterDraft(user);
  expect(draftInStorage()).toBe(true);
  cleanup();

  stub.setRoute('POST', '/api/auth/refresh', { status: 401, body: { ok: false, code: 'UNAUTHENTICATED' } });
  renderAt('/posts/new');
  await waitFor(() => expect(window.location.pathname).toBe('/login'));
  expect(draftInStorage()).toBe(true);
  cleanup();

  stub.setRoute('POST', '/api/auth/refresh', { body: { ok: true, accessToken: 'next', user: fixtureOtherUser } });
  stub.setRoute('GET', '/api/auth/me', { body: { ok: true, user: fixtureOtherUser } });
  renderAt('/posts/new');
  expect(await screen.findByRole('textbox', { name: 'Title' })).toHaveValue('');
  expect(screen.queryByText('We kept your unsaved text.')).not.toBeInTheDocument();
  expect(draftInStorage()).toBe(true);
});

it('clears the draft after publishing, even if the request finishes on another page', async () => {
  const user = userEvent.setup();
  let resolve!: (value: { body: unknown }) => void;
  stub.setRoute('POST', '/api/posts', () => new Promise((answer) => { resolve = answer; }));
  renderAt('/posts/new');
  await enterDraft(user);
  expect(draftInStorage()).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Publish' }));
  await user.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('button', { name: 'Community' }));
  expect(window.location.pathname).toBe('/people');
  resolve({ body: { ok: true, post: makePost({ id: postId }) } });
  expect(await screen.findByText('Published.')).toBeInTheDocument();
  expect(window.location.pathname).toBe('/people');
  expect(draftInStorage()).toBe(false);
});

it('clears the draft on logout', async () => {
  const user = userEvent.setup();
  stub.setRoute('POST', '/api/auth/logout', { body: { ok: true } });
  renderAt('/posts/new');
  await enterDraft(user);
  expect(draftInStorage()).toBe(true);
  await user.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('button', { name: 'Log out' }));
  await waitFor(() => expect(window.location.pathname).toBe('/'));
  expect(draftInStorage()).toBe(false);
});

it('clears the draft when logging out from the suspended screen', async () => {
  const user = userEvent.setup();
  renderAt('/posts/new');
  await enterDraft(user);
  expect(draftInStorage()).toBe(true);
  cleanup();
  stub.setRoute('POST', '/api/auth/refresh', { status: 403, body: { ok: false, code: 'SUSPENDED', until: null } });
  stub.setRoute('POST', '/api/auth/logout', { body: { ok: true } });
  renderAt('/posts/new');
  await user.click(await screen.findByRole('button', { name: 'Log out' }));
  await waitFor(() => expect(window.location.pathname).toBe('/login'));
  expect(draftInStorage()).toBe(false);
});

it('clears the draft when the account is deleted', async () => {
  const user = userEvent.setup();
  stub.setRoute('DELETE', '/api/users/me', { body: { ok: true } });
  renderAt('/posts/new');
  await enterDraft(user);
  expect(draftInStorage()).toBe(true);
  await user.click(within(screen.getByRole('navigation', { name: 'Primary navigation' })).getByRole('button', { name: 'Settings' }));
  await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
  await user.type(screen.getByLabelText('Password'), 'password123');
  await user.click(screen.getByRole('button', { name: 'Delete my account' }));
  expect(await screen.findByText('Your account was deleted.')).toBeInTheDocument();
  expect(draftInStorage()).toBe(false);
});

it('allows publishing when storage is disabled', async () => {
  const user = userEvent.setup();
  const post = makePost({ author: { userId: fixtureUser.id, username: fixtureUser.username, displayName: fixtureUser.displayName, avatarUrl: null } });
  stub.setRoute('POST', '/api/posts', { body: { ok: true, post } });
  stub.setRoute('GET', `/api/posts/${postId}`, { body: { ok: true, post } });
  for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
    vi.spyOn(window.Storage.prototype, method).mockImplementation(() => { throw new Error('Storage disabled'); });
  }
  renderAt('/posts/new');
  await enterDraft(user);
  await user.click(screen.getByRole('button', { name: 'Publish' }));
  expect(await screen.findByRole('heading', { name: post.title })).toBeInTheDocument();
});
