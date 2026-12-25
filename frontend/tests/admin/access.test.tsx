import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminSessionUser, installAdminRoutes } from '../helpers/admin';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

const PATHS = ['/admin', '/admin/people', '/admin/rooms', '/admin/log'] as const;
const HEADINGS = { '/admin': 'Reports', '/admin/people': 'People', '/admin/rooms': 'Rooms', '/admin/log': 'Log' };

let stub: ReturnType<typeof installAppStub>;

// The lazy chunk is compiled once here: under load it would outlast the first wait.
beforeAll(() => import('../../src/app/AdminPages'), 60_000);

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
});

afterEach(() => stub.restore());

const adminCalls = () => stub.calls.filter((call) => call.path.startsWith('/api/admin'));

function signOut() {
  stub.setRoute('POST', '/api/auth/refresh', { status: 401, body: { ok: false, code: 'UNAUTHENTICATED' } });
}

async function htmlOfNotFound(path: string) {
  const view = renderAt(path);
  expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  const html = view.container.innerHTML;
  view.unmount();
  return html;
}

describe.each(['nobody', 'a user'])('for %s', (who) => {
  it.each([...PATHS, '/admin/anything'])('%s is the same page as an unknown address', async (path) => {
    if (who === 'nobody') signOut();
    const unknown = await htmlOfNotFound('/no-such-address');
    expect(await htmlOfNotFound(path)).toBe(unknown);
    expect(adminCalls()).toEqual([]);
  });
});

describe('for an admin', () => {
  beforeEach(() => installAdminRoutes(stub));

  it.each(PATHS)('%s opens with the row of links and says where I am', async (path) => {
    renderAt(path);
    expect(await screen.findByRole('heading', { level: 2, name: HEADINGS[path] })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Admin' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([...PATHS]);
    expect(within(nav).getByRole('link', { current: 'page' })).toHaveAttribute('href', path);
    expect(screen.getByRole('heading', { level: 1, name: 'Admin' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
  });

  it('keeps the focus on the link that was used', async () => {
    const user = userEvent.setup();
    renderAt('/admin');
    const link = await screen.findByRole('link', { name: 'Log' });
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 2, name: 'Log' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Log' })).toHaveFocus();
  });

  it('an address under /admin that is none is not found', async () => {
    renderAt('/admin/anything');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(adminCalls()).toEqual([]);
  });

  it('has "Admin" in the Sidebar, not in the phone bar', async () => {
    const user = userEvent.setup();
    renderAt('/profile');
    const rail = await screen.findByRole('navigation', { name: 'Primary navigation' });
    expect(
      within(screen.getByRole('navigation', { name: 'Mobile navigation' })).queryByRole('button', { name: 'Admin' }),
    ).not.toBeInTheDocument();
    await user.click(within(rail).getByRole('button', { name: 'Admin' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Reports' })).toBeInTheDocument();
    expect(within(rail).getByRole('button', { name: 'Admin' })).toHaveAttribute('aria-current', 'page');
  });

  it('has the link on Profile, on phones only', async () => {
    const user = userEvent.setup();
    renderAt('/profile');
    const main = await screen.findByRole('main');
    const link = await within(main).findByRole('button', { name: 'Admin' });
    expect(link).toHaveClass('md:hidden');
    await user.click(link);
    expect(await screen.findByRole('heading', { level: 2, name: 'Reports' })).toBeInTheDocument();
  });
});

it('shows a user no entry anywhere', async () => {
  renderAt('/profile');
  const main = await screen.findByRole('main');
  await within(main).findByRole('button', { name: 'Settings' });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument());
  expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
});

it('takes a role gained only after a reload', async () => {
  const user = userEvent.setup();
  renderAt('/explore');
  const rail = await screen.findByRole('navigation', { name: 'Primary navigation' });
  stub.setRoute('GET', '/api/auth/me', { status: 200, body: { ok: true, user: adminSessionUser } });
  await user.click(within(rail).getByRole('button', { name: 'Profile' }));
  expect(within(rail).queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();
});
