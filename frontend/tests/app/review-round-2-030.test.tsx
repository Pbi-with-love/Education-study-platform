import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import { setAccessToken } from '../../src/lib/http';
import { installAppStub, renderAt } from '../helpers/app';
import { fixtureOtherUser, fixtureUser } from '../helpers/fixtures';

type User = ReturnType<typeof userEvent.setup>;

describe('Spec 030: deletion only of the shown account', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    window.localStorage.clear();
    stub = installAppStub();
    stub.setRoute('DELETE', '/api/users/me', { status: 200, body: { ok: true } });
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
    vi.restoreAllMocks();
  });

  async function openDialog(user: User) {
    await user.click(await screen.findByRole('button', { name: 'Delete account...' }));
    await user.type(screen.getByLabelText('Password'), 'pass1234');
  }

  const submit = (user: User) =>
    user.click(screen.getByRole('button', { name: 'Delete my account' }));

  const refreshAs = (user: typeof fixtureUser, accessToken: string) =>
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 200,
      body: { ok: true, accessToken, user },
    });

  const deletes = () => stub.calls.filter((c) => c.method === 'DELETE');

  it('sends no DELETE when the cookie now belongs to another user, and ends the session', async () => {
    const user = userEvent.setup();
    renderAt('/settings');
    await openDialog(user);
    window.localStorage.setItem('nexus.test.key', '1');
    refreshAs(fixtureOtherUser, 'tok-user-2');
    await submit(user);

    await waitFor(() => expect(window.location.pathname).toBe('/login'));
    expect(deletes()).toHaveLength(0);
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith('nexus.'))).toEqual([]);
  });

  it('sends one DELETE with exactly the token of its own refresh', async () => {
    const user = userEvent.setup();
    renderAt('/settings');
    await openDialog(user);
    refreshAs(fixtureUser, 'tok-fresh');
    // Another refresh replaces the token in memory between the answer and the DELETE.
    const real = globalThis.fetch;
    globalThis.fetch = (async (input, init) => {
      const res = await real(input, init);
      if (String(input).endsWith('/api/auth/refresh')) {
        const text = res.text.bind(res);
        res.text = async () => {
          const body = await text();
          queueMicrotask(() => queueMicrotask(() => setAccessToken('tok-other')));
          return body;
        };
      }
      return res;
    }) as typeof fetch;
    await submit(user);

    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(deletes()).toHaveLength(1);
    expect(deletes()[0].headers.authorization).toBe('Bearer tok-fresh');
  });

  it('does not repeat a DELETE answered with 401', async () => {
    const user = userEvent.setup();
    stub.setRoute('DELETE', '/api/users/me', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'Invalid token.' },
    });
    renderAt('/settings');
    await openDialog(user);
    await submit(user);

    await waitFor(() => expect(window.location.pathname).toBe('/login'));
    expect(deletes()).toHaveLength(1);
  });

  it('shows why the login page opened, also under StrictMode', async () => {
    const user = userEvent.setup();
    stub.setRoute('DELETE', '/api/users/me', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'Invalid token.' },
    });
    window.history.pushState(null, '', '/settings');
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await openDialog(user);
    await submit(user);

    expect(
      await screen.findByText('Your session has ended. Please log in again.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['success', { status: 200, body: { ok: true } }],
    ['401', { status: 401, body: { ok: false, code: 'UNAUTHENTICATED', message: 'No.' } }],
  ])('a late %s answer leaves a different user logged in', async (_name, answer) => {
    const user = userEvent.setup();
    let resolveDelete!: (res: { status: number; body: unknown }) => void;
    stub.setRoute(
      'DELETE',
      '/api/users/me',
      () => new Promise((resolve) => (resolveDelete = resolve)),
    );
    stub.setRoute('POST', '/api/auth/logout', { status: 200, body: { ok: true } });
    stub.setRoute('POST', '/api/auth/login', {
      status: 200,
      body: { ok: true, accessToken: 'tok-user-2', user: fixtureOtherUser },
    });

    renderAt('/explore');
    await user.click(await screen.findByRole('button', { name: 'Settings' }));
    await openDialog(user);
    await submit(user);
    await waitFor(() => expect(deletes()).toHaveLength(1));

    await act(async () => window.history.back());
    await user.click((await screen.findAllByRole('button', { name: /log ?out/i }))[0]);
    await user.click(await screen.findByRole('button', { name: /^Login$/i }));
    await user.type(screen.getByPlaceholderText('you@example.com'), 'maya@example.com');
    await user.type(screen.getByPlaceholderText('Minimum 8 characters'), 'password123');
    await user.click(screen.getByRole('button', { name: /Sign in/i }));
    await screen.findByText('Maya Chen');
    window.localStorage.setItem('nexus.test.key', '1');

    await act(async () => resolveDelete(answer));

    expect(screen.getByText('Maya Chen')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/explore');
    expect(window.localStorage.getItem('nexus.test.key')).toBe('1');
    expect(screen.queryByText('Your account was deleted.')).not.toBeInTheDocument();
  });
});
