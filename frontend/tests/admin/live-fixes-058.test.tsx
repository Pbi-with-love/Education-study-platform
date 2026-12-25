import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  action,
  adminSessionUser,
  adminUser,
  installAdminRoutes,
  person,
  report,
} from '../helpers/admin';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureUser } from '../helpers/fixtures';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

let stub: ReturnType<typeof installAppStub>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const meAdmin = adminUser(1, {
  role: 'admin',
  person: person(1, {
    userId: fixtureUser.id,
    username: fixtureUser.username,
    displayName: fixtureUser.displayName,
  }),
});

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

describe('Spec 058 AC5: Admin demotion, group name, Post labels, anonymity & missing places', () => {
  it('removes Admin immediately when giving up own role even if refreshing /me fails', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/users?role=admin', {
      status: 200,
      body: { ok: true, users: [meAdmin, adminUser(4, { role: 'admin' })] },
    });
    stub.setRoute('PATCH', `/api/admin/users/${fixtureUser.id}`, {
      status: 200,
      body: { ok: true, user: { ...meAdmin, role: 'user' } },
    });

    renderAt('/admin/people?view=admins');
    await screen.findByText('You');

    // Make /api/auth/me fail when refreshing after role revoke
    stub.setRoute('GET', '/api/auth/me', { status: 500, body: { ok: false, code: 'INTERNAL' } });

    await user.click(screen.getByRole('button', { name: `Take admin role away: ${fixtureUser.displayName}` }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Stepping down');
    await user.click(within(dialog).getByRole('button', { name: 'Take role away' }));

    await waitFor(() => expect(window.location.pathname).toBe('/explore'));
    expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();

    // Navigating to /admin shows Page not found and sends no new /api/admin requests
    const adminCallsBefore = stub.calls.filter((c) => c.path.startsWith('/api/admin')).length;
    act(() => {
      window.history.pushState(null, '', '/admin');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(stub.calls.filter((c) => c.path.startsWith('/api/admin')).length).toBe(adminCallsBefore);
  });

  it('guards against an older in-flight /me response restoring Admin after giving up own role', async () => {
    const user = userEvent.setup();
    const olderMe = deferred<{ status: number; body: unknown }>();
    let meCalls = 0;

    stub.setRoute('GET', '/api/admin/users?role=admin', {
      status: 200,
      body: { ok: true, users: [meAdmin, adminUser(4, { role: 'admin' })] },
    });
    stub.setRoute('PATCH', `/api/admin/users/${fixtureUser.id}`, {
      status: 200,
      body: { ok: true, user: { ...meAdmin, role: 'user' } },
    });
    // Trigger an older /me via a background 403 NOT_ADMIN on another request
    stub.setRoute('GET', '/api/admin/reports?status=open', {
      status: 403,
      body: { ok: false, code: 'NOT_ADMIN' },
    });

    renderAt('/admin/people?view=admins');
    await screen.findByText('You');

    // Now make the next /api/auth/me hang with a stale admin response
    stub.setRoute('GET', '/api/auth/me', () => {
      meCalls += 1;
      if (meCalls === 1) return olderMe.promise;
      return { status: 500, body: { ok: false, code: 'INTERNAL' } };
    });

    // Click Take role away -> demotes immediately even while older /me is pending
    await user.click(screen.getByRole('button', { name: `Take admin role away: ${fixtureUser.displayName}` }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'Stepping down');
    await user.click(within(dialog).getByRole('button', { name: 'Take role away' }));

    await waitFor(() => expect(window.location.pathname).toBe('/explore'));
    expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();

    // Older /me resolves late with role: 'admin' -> must NOT restore Admin
    await act(async () => {
      olderMe.resolve({ status: 200, body: { ok: true, user: adminSessionUser } });
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('shows group name on group reports, labels posts "Post" in reports & log, preserves anonymity and handles missing places', async () => {
    stub.setRoute('GET', '/api/admin/reports?status=open', {
      status: 200,
      body: {
        ok: true,
        hasMore: false,
        reports: [
          report({
            id: 'r-group',
            targetType: 'message',
            room: null,
            group: { id: 'g-1', name: 'Algorithms Squad' },
            content: 'Group spam',
          }),
          report({
            id: 'r-post',
            targetType: 'post',
            room: null,
            group: null,
            content: 'Post excerpt',
          }),
          report({
            id: 'r-anon',
            targetType: 'question',
            isAnonymous: true,
            reportedUser: null,
            room: null,
            group: null,
            content: 'Anonymous Q',
          }),
        ],
      },
    });

    const view = renderAt('/admin');
    const items = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(items).toHaveLength(3);

    // Group report shows group name, omits Room
    expect(items[0]).toHaveTextContent('Group');
    expect(items[0]).toHaveTextContent('Algorithms Squad');
    expect(items[0]).not.toHaveTextContent('Room');

    // Post report calls it "Post", handles missing room/group
    expect(items[1]).toHaveTextContent('Post');
    expect(items[1]).not.toHaveTextContent(/^Text/);
    expect(items[1]).not.toHaveTextContent('Room');
    expect(items[1]).not.toHaveTextContent('Group');

    // Anonymous report preserves anonymity, no Suspend button
    expect(items[2]).toHaveTextContent('Anonymous question. The person who asked is not shown, to admins either.');
    expect(within(items[2]).queryByRole('button', { name: /Suspend/ })).not.toBeInTheDocument();
    view.unmount();

    // Action history also calls a post "Post"
    stub.setRoute('GET', '/api/admin/actions', {
      status: 200,
      body: {
        ok: true,
        hasMore: false,
        actions: [
          action({ id: 'a-post-1', action: 'content.hide', targetType: 'post', targetId: '3f1c7a90-0000-0000-0000-000000000000' }),
          action({ id: 'a-post-2', action: 'content.restore', targetType: 'post', targetId: null }),
        ],
      },
    });
    renderAt('/admin/log');
    const logItems = within(await screen.findByRole('list')).getAllByRole('listitem');
    expect(logItems[0]).toHaveTextContent('Post 3f1c7a90');
    expect(logItems[1]).toHaveTextContent('Post');
  });
});

describe('Spec 058 AC7 (056 missing cases)', () => {
  it('picks up an admin role gained after a reload', async () => {
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 200,
      body: { ok: true, accessToken: 'tok-user', user: fixtureUser },
    });
    stub.setRoute('GET', '/api/auth/me', { status: 200, body: { ok: true, user: fixtureUser } });

    const first = renderAt('/explore');
    const rail = await screen.findByRole('navigation', { name: 'Primary navigation' });
    expect(within(rail).queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();
    first.unmount();

    // Reload after role is granted on server
    installAdminRoutes(stub);
    renderAt('/explore');
    const railAfter = await screen.findByRole('navigation', { name: 'Primary navigation' });
    expect(await within(railAfter).findByRole('button', { name: 'Admin' })).toBeInTheDocument();
  });

  it('coalesces concurrent NOT_ADMIN refusals into a single /api/auth/me request', async () => {
    const meGate = deferred<{ status: number; body: unknown }>();
    let meCallsAfterBoot = 0;

    renderAt('/admin');
    await screen.findByRole('heading', { level: 2, name: 'Reports' });

    const beforeMe = stub.calls.filter((c) => c.path === '/api/auth/me').length;
    stub.setRoute('GET', '/api/auth/me', () => {
      meCallsAfterBoot += 1;
      return meGate.promise;
    });
    stub.setRoute('GET', '/api/admin/reports?status=open', { status: 403, body: { ok: false, code: 'NOT_ADMIN' } });
    stub.setRoute('GET', '/api/admin/users?role=admin', { status: 403, body: { ok: false, code: 'NOT_ADMIN' } });

    // Trigger two admin loads that both return 403 NOT_ADMIN while /me is in flight
    const user = userEvent.setup();
    await user.click(screen.getByRole('link', { name: 'People' }));
    await user.click(await screen.findByRole('tab', { name: 'Admins' }));
    await user.click(screen.getByRole('link', { name: 'Reports' }));

    await waitFor(() => expect(meCallsAfterBoot).toBe(1));
    await act(async () => {
      meGate.resolve({ status: 200, body: { ok: true, user: fixtureUser } });
    });

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(stub.calls.filter((c) => c.path === '/api/auth/me').length).toBe(beforeMe + 1);
  });

  it('handles ROOM_CLOSED on close room and USER_NOT_FOUND on user command cleanly', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/reports?status=open', {
      status: 200,
      body: { ok: true, reports: [report()], hasMore: false },
    });
    stub.setRoute('POST', '/api/admin/rooms/room-1/close', {
      status: 409,
      body: { ok: false, code: 'ROOM_CLOSED' },
    });

    const view = renderAt('/admin');
    await user.click(await screen.findByRole('button', { name: 'Close room DSA - Graph Sprint' }));
    const closeDialog = screen.getByRole('dialog');
    await user.type(within(closeDialog).getByRole('textbox', { name: 'Reason' }), 'Closing');
    await user.click(within(closeDialog).getByRole('button', { name: 'Close room' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('This room is closed already.')).toBeInTheDocument();
    view.unmount();

    // USER_NOT_FOUND on People page
    stub.setRoute('GET', '/api/admin/users?q=per', {
      status: 200,
      body: { ok: true, users: [adminUser(2)] },
    });
    stub.setRoute('PATCH', '/api/admin/users/user-2', {
      status: 404,
      body: { ok: false, code: 'USER_NOT_FOUND' },
    });

    renderAt('/admin/people?q=per');
    await user.click(await screen.findByRole('button', { name: 'Make admin: Person 2' }));
    const roleDialog = screen.getByRole('dialog');
    await user.type(within(roleDialog).getByRole('textbox', { name: 'Reason' }), 'Promote');
    await user.click(within(roleDialog).getByRole('button', { name: 'Make admin' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('This account no longer exists.')).toBeInTheDocument();
  });

  it('navigates to /login when Try again on SuspendedScreen returns 401', async () => {
    const user = userEvent.setup();
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 403,
      body: { ok: false, code: 'SUSPENDED', message: 'This account is suspended.', until: '2027-01-02T12:00:00.000Z' },
    });

    renderAt('/explore');
    expect(await screen.findByRole('heading', { name: 'This account is suspended' })).toBeInTheDocument();

    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'Refresh session is no longer valid.' },
    });

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
    expect(screen.queryByRole('heading', { name: 'This account is suspended' })).not.toBeInTheDocument();
  });
});
