import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdminUser } from '@nexus/contracts';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminSessionUser, adminUser, installAdminRoutes, person } from '../helpers/admin';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureUser } from '../helpers/fixtures';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;
const users = (list: AdminUser[]) => ({ status: 200, body: { ok: true, users: list } });
const refusal = (status: number, code: string) => ({ status, body: { ok: false, code } });
const me = adminUser(1, {
  role: 'admin',
  person: person(1, { userId: fixtureUser.id, username: fixtureUser.username, displayName: fixtureUser.displayName }),
});
const userCalls = () => stub.calls.filter((call) => call.method === 'GET' && call.path.startsWith('/api/admin/users'));
const sent = (method: string, path: string) => stub.calls.find((call) => call.method === method && call.path === path)?.jsonBody;

// The lazy chunk is compiled once here: under load it would outlast the first wait.
beforeAll(() => import('../../src/app/AdminPages'), 60_000);

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => {
  stub.restore();
  vi.useRealTimers();
});

const rows = async () => within(await screen.findByRole('list')).getAllByRole('listitem');

async function open(list: AdminUser[], address = '/admin/people?q=per', query = 'q=per', after = list) {
  stub.setRoute('GET', `/api/admin/users?${query}`, users(list), users(after));
  const user = userEvent.setup();
  const view = renderAt(address);
  await screen.findByRole('list');
  return { user, view };
}

async function confirm(user: ReturnType<typeof userEvent.setup>, button: string, reason = 'Because') {
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), reason);
  await user.click(within(dialog).getByRole('button', { name: button }));
}

describe('lists', () => {
  it('waits for a word and sends nothing before', async () => {
    renderAt('/admin/people');
    expect(await screen.findByText('Search by name or username.')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search people' })).toHaveAttribute('maxlength', '50');
    expect(userCalls()).toEqual([]);
  });

  it('searches 300 ms after the last key, and replaces the address', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/users?q=maya', users([adminUser(2)]));
    renderAt('/admin/people');
    await user.type(await screen.findByRole('searchbox'), 'maya');
    expect(userCalls()).toEqual([]);
    expect(await screen.findByText('Person 2')).toBeInTheDocument();
    expect(userCalls().map((call) => call.path)).toEqual(['/api/admin/users?q=maya']);
    expect(window.location.search).toBe('?q=maya');
  });

  it('follows Back and keeps the place over F5', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/users?role=admin', users([me]));
    stub.setRoute('GET', '/api/admin/users?q=per', users([adminUser(2)]));
    const view = renderAt('/admin/people?q=per');
    expect(await screen.findByText('Person 2')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Admins' }));
    expect(await screen.findByText('You')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    await act(async () => window.history.back());
    expect(await screen.findByText('Person 2')).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('per');
    view.unmount();
    renderAt('/admin/people?view=admins');
    expect(await screen.findByRole('tab', { name: 'Admins' })).toHaveAttribute('aria-selected', 'true');
  });

  it('shows each person with badges, the join date and the suspension, never an email', async () => {
    const { view } = await open([
      adminUser(2, { suspension: { until: '2026-12-27T12:00:00.000Z' } }),
      adminUser(3, { suspension: { until: null } }),
      me,
    ]);
    const [timed, open_, mine] = await rows();
    expect(timed).toHaveTextContent('Person 2');
    expect(timed).toHaveTextContent('@person2');
    expect(timed).toHaveTextContent('Joined 1 Dec 2026');
    expect(timed).toHaveTextContent(/Suspended until 27 Dec 2026, \d\d:00/);
    expect(open_).toHaveTextContent('Suspended until an admin lifts it');
    expect(mine).toHaveTextContent('Admin');
    expect(mine).toHaveTextContent('You');
    expect(view.container).not.toHaveTextContent('@example.com');
  });

  it('says when only the first 50 are shown', async () => {
    await open(Array.from({ length: 50 }, (_, i) => adminUser(i + 2)));
    expect(screen.getByText('Only the first 50 are shown. Type more of the name.')).toBeInTheDocument();
  });

  it.each([
    ['/admin/people?q=zzz', 'q=zzz', 'Nobody found.'],
    ['/admin/people?view=suspended', 'suspended=true', 'Nobody is suspended.'],
  ])('%s when empty', async (address, query, text) => {
    stub.setRoute('GET', `/api/admin/users?${query}`, users([]));
    renderAt(address);
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('has its own failed state', async () => {
    stub.setRoute('GET', '/api/admin/users?q=per', refusal(500, 'INTERNAL'));
    renderAt('/admin/people?q=per');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this.');
  });

  it('offers only what each kind of person allows', async () => {
    await open([adminUser(2), adminUser(3, { suspension: { until: null } }), adminUser(4, { role: 'admin' }), me]);
    const names = (await rows()).map((row) =>
      within(row).queryAllByRole('button').map((button) => button.textContent),
    );
    expect(names).toEqual([
      ['Suspend', 'Make admin'],
      ['Change suspension', 'Lift suspension'],
      ['Take admin role away'],
      ['Take admin role away'],
    ]);
  });
});

describe('suspensions', () => {
  it.each([
    ['1 day', '2026-12-26T12'],
    ['7 days', '2027-01-01T12'],
    ['30 days', '2027-01-24T12'],
    ['Until an admin lifts it', null],
  ])('%s', async (length, until) => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-25T12:00:00.000Z') });
    const { user } = await open([adminUser(2)]);
    stub.setRoute('PUT', '/api/admin/users/user-2/suspension', { status: 200, body: { ok: true } });
    await user.click(screen.getByRole('button', { name: 'Suspend Person 2' }));
    await user.click(screen.getByRole('radio', { name: length }));
    await confirm(user, 'Suspend');
    expect(await screen.findByText('Person 2 is suspended.')).toBeInTheDocument();
    const body = sent('PUT', '/api/admin/users/user-2/suspension') as { until: string | null };
    expect(body.until === null ? null : body.until.slice(0, 13)).toBe(until);
    expect(body).not.toHaveProperty('reportId');
  });

  it('changes one, then loads the list again', async () => {
    const { user } = await open([adminUser(2, { suspension: { until: null } })]);
    stub.setRoute('PUT', '/api/admin/users/user-2/suspension', { status: 200, body: { ok: true } });
    await user.click(screen.getByRole('button', { name: 'Change suspension: Person 2' }));
    expect(screen.getByRole('dialog', { name: 'Change the suspension of Person 2?' })).toBeInTheDocument();
    await confirm(user, 'Save');
    expect(await screen.findByText('The suspension was changed.')).toBeInTheDocument();
    expect(userCalls()).toHaveLength(2);
  });

  it('lifts one', async () => {
    const { user } = await open([adminUser(2, { suspension: { until: null } })]);
    stub.setRoute('DELETE', '/api/admin/users/user-2/suspension', { status: 200, body: { ok: true } });
    await user.click(screen.getByRole('button', { name: 'Lift suspension: Person 2' }));
    expect(screen.getByRole('dialog', { name: 'Lift the suspension of Person 2?' })).toBeInTheDocument();
    await confirm(user, 'Lift suspension');
    expect(await screen.findByText('Person 2 can use Nexus again.')).toBeInTheDocument();
    expect(sent('DELETE', '/api/admin/users/user-2/suspension')).toEqual({ reason: 'Because' });
  });

  it.each([
    [403, 'INVALID_TARGET', "Admins can't be suspended. Take the role away first."],
  ])('keeps the dialog on %s %s', async (status, code, text) => {
    const { user } = await open([adminUser(2)]);
    stub.setRoute('PUT', '/api/admin/users/user-2/suspension', refusal(status, code));
    await user.click(screen.getByRole('button', { name: 'Suspend Person 2' }));
    await confirm(user, 'Suspend', 'Kept');
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByRole('textbox', { name: 'Reason' })).toHaveValue('Kept');
  });

  it('closes and loads again for an account that is gone', async () => {
    const { user } = await open([adminUser(2)], '/admin/people?q=per', 'q=per', []);
    stub.setRoute('PUT', '/api/admin/users/user-2/suspension', refusal(404, 'USER_NOT_FOUND'));
    await user.click(screen.getByRole('button', { name: 'Suspend Person 2' }));
    await confirm(user, 'Suspend');
    expect(await screen.findByText('This account no longer exists.')).toBeInTheDocument();
    expect(await screen.findByText('Nobody found.')).toBeInTheDocument();
  });
});

describe('roles', () => {
  it('makes an admin', async () => {
    const { user } = await open([adminUser(2)]);
    stub.setRoute('PATCH', '/api/admin/users/user-2', { status: 200, body: { ok: true } });
    await user.click(screen.getByRole('button', { name: 'Make admin: Person 2' }));
    const dialog = screen.getByRole('dialog', { name: 'Make Person 2 an admin?' });
    expect(dialog).toHaveTextContent('They can read every report, look into every room, suspend people and make other admins.');
    await confirm(user, 'Make admin');
    expect(await screen.findByText('Person 2 is an admin now.')).toBeInTheDocument();
    expect(sent('PATCH', '/api/admin/users/user-2')).toEqual({ role: 'admin', reason: 'Because' });
  });

  it('refuses a suspended account with the words of the spec', async () => {
    const { user } = await open([adminUser(2)]);
    stub.setRoute('PATCH', '/api/admin/users/user-2', refusal(409, 'INVALID_STATE'));
    await user.click(screen.getByRole('button', { name: 'Make admin: Person 2' }));
    await confirm(user, 'Make admin');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "A suspended account can't become an admin. Lift the suspension first.",
    );
  });

  it("takes another admin's role away", async () => {
    const { user } = await open([adminUser(2, { role: 'admin' })]);
    stub.setRoute('PATCH', '/api/admin/users/user-2', { status: 200, body: { ok: true } });
    await user.click(screen.getByRole('button', { name: 'Take admin role away: Person 2' }));
    expect(screen.getByRole('dialog', { name: 'Take the admin role from Person 2?' })).toBeInTheDocument();
    await confirm(user, 'Take role away');
    expect(await screen.findByText('Person 2 is no longer an admin.')).toBeInTheDocument();
    expect(sent('PATCH', '/api/admin/users/user-2')).toEqual({ role: 'user', reason: 'Because' });
  });

  it('keeps the only admin', async () => {
    const { user } = await open([me]);
    stub.setRoute('PATCH', `/api/admin/users/${fixtureUser.id}`, refusal(409, 'LAST_ADMIN'));
    await user.click(screen.getByRole('button', { name: `Take admin role away: ${fixtureUser.displayName}` }));
    await confirm(user, 'Take role away');
    expect(await screen.findByRole('alert')).toHaveTextContent('This is the only admin. Make someone else an admin first.');
  });

  it('sends me to Explore after my own, without asking the admin lists again', async () => {
    const { user } = await open([me]);
    stub.setRoute('PATCH', `/api/admin/users/${fixtureUser.id}`, { status: 200, body: { ok: true } });
    await user.click(screen.getByRole('button', { name: `Take admin role away: ${fixtureUser.displayName}` }));
    expect(screen.getByRole('dialog', { name: 'Give up your admin role?' })).toBeInTheDocument();
    stub.setRoute('GET', '/api/auth/me', { status: 200, body: { ok: true, user: { ...adminSessionUser, role: 'user' } } });
    const before = stub.calls.length;
    await confirm(user, 'Take role away');
    expect(await screen.findByText('You are no longer an admin.')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/explore');
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument());
    const later = stub.calls.slice(before).filter((call) => call.method === 'GET' && call.path.startsWith('/api/admin'));
    expect(later).toEqual([]);
  });
});
