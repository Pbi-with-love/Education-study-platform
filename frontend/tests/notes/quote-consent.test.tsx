import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NotesAboutMeResponse } from '@nexus/contracts';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installAppStub, renderAt } from '../helpers/app';
import { makePost, noteId, postAuthor, postId } from '../helpers/posts';
import { disconnectSocket } from '../../src/lib/socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));

const item: NotesAboutMeResponse['notes'][number] = {
  id: noteId,
  body: 'My words about BFS.',
  saidAt: '2026-12-19T10:00:00.000Z',
  pinnedBy: postAuthor,
  publicStatus: 'asked',
  post: { id: postId, title: 'Older title', version: 1 },
};
const list = '/api/notes/about-me';
const postPath = `/api/posts/${postId}`;
const consent = `/api/notes/${noteId}/consent`;
const reply = (post = makePost()) => ({ body: { ok: true, post } });
const refusal = (code: string, status = 409) => ({ status, body: { ok: false, code, message: 'opaque' } });
let stub: ReturnType<typeof installAppStub>;

beforeEach(() => {
  pool.reset();
  stub = installAppStub();
  stub.setRoute('GET', list, { body: { ok: true, notes: [item] } });
  stub.setRoute('GET', postPath, reply());
});
afterEach(() => {
  cleanup();
  disconnectSocket();
  stub.restore();
});
const payloads = () => stub.calls.filter((call) => call.path === consent).map((call) => call.jsonBody);
async function read(user: ReturnType<typeof userEvent.setup>, name = 'Read the post') {
  await user.click(await screen.findByRole('button', { name }));
  return within(await screen.findByRole('dialog', { name: 'Make your words public?' }));
}

it('agrees only to the loaded version and keeps the text on focus and reconnect', async () => {
  const user = userEvent.setup();
  stub.setRoute('PUT', consent, { body: { ok: true, publicStatus: 'agreed' } });
  renderAt('/notes?tab=about-me');
  const dialog = await read(user);
  expect(await dialog.findByText('Start with the invariant.')).toBeInTheDocument();
  expect(dialog.getByText(item.body)).toBeInTheDocument();
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
  });
  expect(stub.calls.filter((call) => call.path === postPath)).toHaveLength(1);
  await user.click(dialog.getByRole('button', { name: 'Agree' }));
  expect(payloads()).toEqual([{ agree: true, postVersion: 3 }]);
});

it('requires a new click after an edit and covers the new text again', async () => {
  const user = userEvent.setup();
  stub.setRoute('GET', postPath, reply(makePost({ isCovered: true })), reply(makePost({ isCovered: true, body: 'New text', version: 4 })));
  stub.setRoute('PUT', consent, refusal('POST_CHANGED'), { body: { ok: true, publicStatus: 'agreed' } });
  renderAt('/notes?tab=about-me');
  const dialog = await read(user);
  expect(await dialog.findByRole('button', { name: 'Show anyway' })).toBeEnabled();
  expect(dialog.queryByText('Start with the invariant.')).not.toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Agree' })).toBeDisabled();
  await user.click(dialog.getByRole('button', { name: 'Show anyway' }));
  await user.click(dialog.getByRole('button', { name: 'Agree' }));
  expect(await dialog.findByText('The post was changed while you were reading. This is the new text.')).toBeInTheDocument();
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Show anyway' })).toBeEnabled());
  expect(dialog.queryByText('New text')).not.toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Agree' })).toBeDisabled();
  expect(payloads()).toEqual([{ agree: true, postVersion: 3 }]);
  await user.click(dialog.getByRole('button', { name: 'Show anyway' }));
  expect(dialog.getByText('New text')).toBeInTheDocument();
  await user.click(dialog.getByRole('button', { name: 'Agree' }));
  expect(payloads()).toEqual([{ agree: true, postVersion: 3 }, { agree: true, postVersion: 4 }]);
});

it('disables consent when the post reload fails', async () => {
  const user = userEvent.setup();
  stub.setRoute('GET', postPath, reply(), refusal('INTERNAL', 500));
  stub.setRoute('PUT', consent, refusal('POST_CHANGED'));
  renderAt('/notes?tab=about-me');
  const dialog = await read(user);
  await dialog.findByText('Start with the invariant.');
  await user.click(dialog.getByRole('button', { name: 'Agree' }));
  expect(await dialog.findByRole('button', { name: 'Try again' })).toBeEnabled();
  expect(dialog.getByRole('button', { name: 'Agree' })).toBeDisabled();
});

it('closes and reloads the list when the post is gone', async () => {
  const user = userEvent.setup();
  stub.setRoute('GET', postPath, refusal('POST_NOT_FOUND', 404));
  renderAt('/notes?tab=about-me');
  await user.click(await screen.findByRole('button', { name: 'Read the post' }));
  expect(await screen.findByText('This post is no longer there.')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(stub.calls.filter((call) => call.path === list).length).toBeGreaterThan(1);
});

it.each([['asked', 'No'], ['agreed', 'Take back']] as const)('can decline from %s without fetching the post', async (publicStatus, button) => {
  const user = userEvent.setup();
  stub.setRoute('GET', list,
    { body: { ok: true, notes: [{ ...item, publicStatus }] } },
    { body: { ok: true, notes: [{ ...item, publicStatus: 'declined' }] } },
  );
  stub.setRoute('PUT', consent, { body: { ok: true, publicStatus: 'declined' } });
  renderAt('/notes?tab=about-me');
  await user.click(await screen.findByRole('button', { name: button }));
  expect(await screen.findByRole('button', { name: 'Read the post again' })).toBeInTheDocument();
  expect(payloads()).toEqual([{ agree: false }]);
  expect(stub.calls.some((call) => call.path === postPath)).toBe(false);
});

it.each([false, true])('uses the standalone consent payload even when the note got a post meanwhile (%s)', async (moved) => {
  const user = userEvent.setup();
  stub.setRoute('GET', list,
    { body: { ok: true, notes: [{ ...item, post: null }] } },
    { body: { ok: true, notes: [moved ? item : { ...item, post: null, publicStatus: 'agreed' }] } },
  );
  stub.setRoute('PUT', consent, moved ? refusal('POST_CHANGED') : { body: { ok: true, publicStatus: 'agreed' } });
  renderAt('/notes?tab=about-me');
  await user.click(await screen.findByRole('button', { name: 'Agree' }));
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Agree' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(payloads()).toEqual([{ agree: true }]);
  if (moved) expect(await screen.findByText('This is now meant for a post. Read the post first.')).toBeInTheDocument();
});

it('keeps a covered text to be opened again after a failed reload', async () => {
  const user = userEvent.setup();
  stub.setRoute('GET', postPath, reply(makePost({ isCovered: true })), refusal('INTERNAL', 500),
    reply(makePost({ isCovered: true, body: 'New text', version: 4 })));
  stub.setRoute('PUT', consent, refusal('POST_CHANGED'), { body: { ok: true, publicStatus: 'agreed' } });
  renderAt('/notes?tab=about-me');
  const dialog = await read(user);
  const changed = 'The post was changed while you were reading. This is the new text.';
  await user.click(await dialog.findByRole('button', { name: 'Show anyway' }));
  await user.click(dialog.getByRole('button', { name: 'Agree' }));
  const retry = await dialog.findByRole('button', { name: 'Try again' });
  expect(dialog.queryByText(changed)).not.toBeInTheDocument();
  await user.click(dialog.getByRole('button', { name: 'Show anyway' }));
  await user.click(retry);
  expect(await dialog.findByText(changed)).toHaveFocus();
  expect(dialog.queryByText('New text')).not.toBeInTheDocument();
  expect(dialog.getByRole('button', { name: 'Agree' })).toBeDisabled();
  expect(payloads()).toHaveLength(1);
  await user.click(dialog.getByRole('button', { name: 'Show anyway' }));
  await user.click(dialog.getByRole('button', { name: 'Agree' }));
  expect(payloads()).toEqual([{ agree: true, postVersion: 3 }, { agree: true, postVersion: 4 }]);
});
