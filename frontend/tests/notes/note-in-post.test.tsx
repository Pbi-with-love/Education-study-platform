import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakeSocketPool } from '../helpers/fake-socket';
import { installAppStub, renderAt } from '../helpers/app';
import { makeNote, postId } from '../helpers/posts';
import { disconnectSocket } from '../../src/lib/socket';

const pool = createFakeSocketPool();
vi.mock('socket.io-client', () => ({ io: () => pool.io() }));
let stub: ReturnType<typeof installAppStub>;
beforeEach(() => {
  pool.reset();
  stub = installAppStub();
});
afterEach(() => {
  cleanup();
  disconnectSocket();
  stub.restore();
});

it('links to an attached post and reserves the writing shortcut for eligible notes', async () => {
  const unattached = makeNote({ body: 'Unattached note' });
  const attached = makeNote({ id: 'attached', post: { id: postId, title: 'Graph notes' }, publicStatus: 'agreed' });
  stub.setRoute('GET', '/api/notes', { body: { ok: true, notes: [attached, unattached], hasMore: false } });
  const user = userEvent.setup();
  renderAt('/notes');
  expect(await screen.findByRole('link', { name: 'Graph notes' })).toHaveAttribute('href', `/posts/${postId}`);
  expect(screen.getByText('Readers see this.')).toBeInTheDocument();
  const [first, second] = screen.getAllByRole('article');
  await user.click(within(first).getByRole('button', { name: /Actions for note/ }));
  expect(screen.queryByRole('menuitem', { name: 'Write a post with this' })).not.toBeInTheDocument();
  await user.keyboard('{Escape}');
  await user.click(within(second).getByRole('button', { name: /Actions for note/ }));
  await user.click(screen.getByRole('menuitem', { name: 'Write a post with this' }));
  expect(window.location.pathname).toBe('/posts/new');
  expect(await screen.findByRole('checkbox', { name: /Unattached note/ })).toBeChecked();
});
