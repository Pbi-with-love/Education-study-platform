import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminRoom, installAdminRoutes } from '../helpers/admin';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;
const list = '/api/admin/rooms?status=active&page=1';
const page = (rooms: ReturnType<typeof adminRoom>[], hasMore = false) => ({
  status: 200,
  body: { ok: true, rooms, hasMore },
});
const roomCalls = () => stub.calls.filter((call) => call.path.startsWith('/api/admin/rooms'));

// The lazy chunk is compiled once here: under load it would outlast the first wait.
beforeAll(() => import('../../src/app/AdminPages'), 60_000);

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => stub.restore());

describe('rooms', () => {
  it('shows each room with its host, who is in it and both actions', async () => {
    stub.setRoute('GET', list, page([adminRoom({ participantCount: 3 }), adminRoom({ id: 'room-2', slug: 'open-one', title: 'Open one', visibility: 'public', participantCount: 1 })]));
    renderAt('/admin/rooms');
    const [first, second] = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(first).toHaveTextContent('DSA - Graph Sprint');
    expect(first).toHaveTextContent('Private');
    expect(first).toHaveTextContent('Hosted by Alex Rivera · 3 people online · Created 20 Dec 2026');
    expect(second).toHaveTextContent('1 person online');
    expect(second).not.toHaveTextContent('Private');
    expect(within(first).getByRole('link', { name: 'Look into the room: DSA - Graph Sprint' })).toHaveAttribute('href', '/rooms/dsa-graph-sprint');
    expect(within(first).getByRole('button', { name: 'Close room DSA - Graph Sprint' })).toBeInTheDocument();
  });

  it('offers nothing for closed rooms, and keeps the choice in the address', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/rooms?status=closed&page=1', page([adminRoom({ status: 'archived' })]));
    renderAt('/admin/rooms');
    expect(await screen.findByText('No rooms found.')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Closed' }));
    const row = await screen.findByRole('listitem');
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
    expect(window.location.search).toBe('?status=closed');
    await act(async () => window.history.back());
    expect(await screen.findByText('No rooms found.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Active' })).toHaveAttribute('aria-selected', 'true');
  });

  it('searches 300 ms after the last key, keeps the word on F5 and drops the page', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/rooms?status=active&page=2', page([adminRoom()]));
    stub.setRoute('GET', '/api/admin/rooms?q=graph&status=active&page=1', page([adminRoom({ title: 'Graph night' })]));
    const view = renderAt('/admin/rooms?page=2');
    const field = await screen.findByRole('searchbox', { name: 'Search by title' });
    expect(field).toHaveAttribute('maxlength', '100');
    await user.type(field, 'graph');
    expect(roomCalls().some((call) => call.path.includes('q='))).toBe(false);
    expect(await screen.findByText('Graph night')).toBeInTheDocument();
    expect(roomCalls().filter((call) => call.path.includes('q=')).map((call) => call.path)).toEqual([
      '/api/admin/rooms?q=graph&status=active&page=1',
    ]);
    expect(window.location.search).toBe('?q=graph');
    view.unmount();
    renderAt(`/admin/rooms${window.location.search}`);
    expect(await screen.findByRole('searchbox', { name: 'Search by title' })).toHaveValue('graph');
  });

  it('goes through pages and reads odd values in the address as the default', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', list, page([adminRoom()], true));
    stub.setRoute('GET', '/api/admin/rooms?status=active&page=2', page([adminRoom({ title: 'Second page' })]));
    renderAt('/admin/rooms?status=nonsense&page=-3');
    await user.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Second page')).toBeInTheDocument();
    expect(window.location.search).toContain('page=2');
  });

  it('closes a room with a reason, says so and moves the focus to the heading', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', list, page([adminRoom()]), page([]));
    stub.setRoute('POST', '/api/admin/rooms/room-1/close', { status: 200, body: { ok: true } });
    renderAt('/admin/rooms');
    await user.click(await screen.findByRole('button', { name: 'Close room DSA - Graph Sprint' }));
    const dialog = screen.getByRole('dialog', { name: 'Close DSA - Graph Sprint?' });
    expect(dialog).toHaveTextContent('Everyone inside is sent out. This cannot be undone.');
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Broke the rules');
    await user.click(within(dialog).getByRole('button', { name: 'Close room' }));
    expect(await screen.findByText('The room is closed.')).toBeInTheDocument();
    expect(stub.calls.find((call) => call.path === '/api/admin/rooms/room-1/close')?.jsonBody).toEqual({ reason: 'Broke the rules' });
    expect(screen.getByText('No rooms found.')).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Rooms' })).toHaveFocus());
  });

  it('closes the dialog and loads again when the room is closed already', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', list, page([adminRoom()]), page([]));
    stub.setRoute('POST', '/api/admin/rooms/room-1/close', { status: 409, body: { ok: false, code: 'ROOM_CLOSED' } });
    renderAt('/admin/rooms');
    await user.click(await screen.findByRole('button', { name: 'Close room DSA - Graph Sprint' }));
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Close room' }));
    expect(await screen.findByText('This room is closed already.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('No rooms found.')).toBeInTheDocument();
  });

  it('keeps the dialog and the text on another refusal, and gives the focus back', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', list, page([adminRoom()]));
    stub.setRoute('POST', '/api/admin/rooms/room-1/close', { status: 500, body: { ok: false, code: 'INTERNAL' } });
    renderAt('/admin/rooms');
    const opener = await screen.findByRole('button', { name: 'Close room DSA - Graph Sprint' });
    await user.click(opener);
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), 'x');
    await user.click(screen.getByRole('button', { name: 'Close room' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong on our side.');
    expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('x');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(opener).toHaveFocus());
  });

  it('has its own failed state', async () => {
    stub.setRoute('GET', list, { status: 500, body: { ok: false, code: 'INTERNAL' } });
    renderAt('/admin/rooms');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this.');
  });
});
