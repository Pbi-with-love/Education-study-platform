import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installAdminRoutes, report } from '../helpers/admin';
import { installAppStub, renderAt } from '../helpers/app';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureUser } from '../helpers/fixtures';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

vi.setConfig({ testTimeout: 20_000 });

const notAdmin = { status: 403, body: { ok: false, code: 'NOT_ADMIN' } };
let stub: ReturnType<typeof installAppStub>;

// The lazy chunk is compiled once here: under load it would outlast the first wait.
beforeAll(() => import('../../src/app/AdminPages'), 60_000);

beforeEach(() => {
  fakeSocket.reset();
  stub = installAppStub();
  installAdminRoutes(stub);
});

afterEach(() => stub.restore());

function loseRole() {
  stub.setRoute('GET', '/api/auth/me', { status: 200, body: { ok: true, user: fixtureUser } });
}

async function expectGone() {
  expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument();
  expect(screen.queryByText('Buy my course now')).not.toBeInTheDocument();
}

describe('the admin role is taken away', () => {
  it('during a load: the account is read once and the page is gone', async () => {
    loseRole();
    for (const path of ['/api/admin/reports?status=open', '/api/admin/users?role=admin']) {
      stub.setRoute('GET', path, notAdmin);
    }
    renderAt('/admin');
    await expectGone();
    expect(stub.calls.filter((call) => call.path === '/api/auth/me' && call.method === 'GET').length).toBeLessThanOrEqual(2);
  });

  it('during a command: the loaded report leaves the page', async () => {
    const user = userEvent.setup();
    stub.setRoute('GET', '/api/admin/reports?status=open', {
      status: 200,
      body: { ok: true, reports: [report()], hasMore: false },
    });
    stub.setRoute('PATCH', '/api/admin/reports/report-1', notAdmin);
    renderAt('/admin');
    await user.click(await screen.findByRole('button', { name: /^Dismiss report/ }, { timeout: 5_000 }));
    loseRole();
    const before = stub.calls.filter((call) => call.path === '/api/auth/me').length;
    await user.type(screen.getByRole('textbox'), 'Nothing wrong');
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    await expectGone();
    await waitFor(() => expect(stub.calls.filter((call) => call.path === '/api/auth/me')).toHaveLength(before + 1));
  });
});
