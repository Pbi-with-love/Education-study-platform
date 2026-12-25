import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { action, installAdminRoutes, person } from '../helpers/admin';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;

// The lazy chunk is compiled once here: under load it would outlast the first wait.
beforeAll(() => import('../../src/app/AdminPages'), 60_000);

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => stub.restore());

const page = (actions: ReturnType<typeof action>[], hasMore = false) => ({
  status: 200,
  body: { ok: true, actions, hasMore },
});

const rows = async () => within(await screen.findByRole('list')).getAllByRole('listitem');

describe('log', () => {
  it('says what it leaves out, and that it is empty', async () => {
    renderAt('/admin/log');
    expect(await screen.findByText('No entries yet.')).toBeInTheDocument();
    expect(screen.getByText('Lines that belong to a report about you are not shown.')).toBeInTheDocument();
  });

  it('shows when, who, what, on whom, why and until when', async () => {
    stub.setRoute(
      'GET',
      '/api/admin/actions',
      page([
        action({
          id: 'a1',
          action: 'user.suspend',
          targetType: 'user',
          targetUser: person(2),
          expiresAt: '2026-12-27T12:00:00.000Z',
        }),
        action({ id: 'a2', actor: null }),
        action({ id: 'a3', action: 'content.hide', targetType: 'question' }),
      ]),
    );
    renderAt('/admin/log');
    const [suspend, close, hide] = await rows();
    expect(suspend).toHaveTextContent('Suspended a person');
    expect(suspend).toHaveTextContent('Person 2 (@person2)');
    expect(suspend).toHaveTextContent('Alex Rivera');
    expect(suspend).toHaveTextContent('Broke the rules');
    expect(suspend).toHaveTextContent(/20 Dec 2026, \d\d:05/);
    expect(suspend).toHaveTextContent(/Until 27 Dec 2026, \d\d:00/);
    expect(close).toHaveTextContent('Closed a room');
    expect(close).toHaveTextContent('Room 3f1c7a90');
    expect(close).toHaveTextContent('Deleted account or the server');
    expect(close).not.toHaveTextContent('Until');
    expect(hide).toHaveTextContent('Question 3f1c7a90');
    expect(hide).not.toHaveTextContent('Deleted account');
  });

  it('has no control but "Load more", and shows an id once', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/actions', page([action({ id: 'a1' }), action({ id: 'a2' })], true));
    stub.setRoute('GET', '/api/admin/actions?before=a2', page([action({ id: 'a2' }), action({ id: 'a3' })]));
    renderAt('/admin/log');
    expect(await rows()).toHaveLength(2);
    const list = screen.getByRole('list');
    expect(within(list).queryByRole('button')).not.toBeInTheDocument();
    expect(within(list).queryByRole('link')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await vi.waitFor(async () => expect(await rows()).toHaveLength(3));
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('keeps the rows when more cannot be loaded', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/actions', page([action({ id: 'a1' })], true));
    stub.setRoute('GET', '/api/admin/actions?before=a1', { status: 500, body: { ok: false, code: 'INTERNAL' } });
    renderAt('/admin/log');
    await user.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this. Try again.');
    expect(await rows()).toHaveLength(1);
  });

  it('has its own failed state with a way to try again', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/actions', { status: 500, body: { ok: false, code: 'INTERNAL' } }, page([]));
    renderAt('/admin/log');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No entries yet.')).toBeInTheDocument();
  });

  it('shows the name of an action it does not know', async () => {
    stub.setRoute('GET', '/api/admin/actions', {
      status: 200,
      body: { ok: true, hasMore: false, actions: [{ ...action(), action: 'group.close' }] },
    });
    renderAt('/admin/log');
    expect((await rows())[0]).toHaveTextContent('group.close');
  });
});
