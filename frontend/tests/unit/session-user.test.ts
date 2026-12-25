import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, http, refreshSession, setAccessToken } from '../../src/lib/http';
import { deleteAccount } from '../../src/services/accountService';
import { login, restoreSession } from '../../src/services/authService';
import { installFetchStub } from '../helpers/fetch-stub';
import { fixtureUser } from '../helpers/fixtures';

const ENDED = { status: 401, message: 'Your session has ended. Please log in again.' };
const EXPIRED = { status: 401, body: { ok: false, message: 'Expired' } };
const OK = { status: 200, body: { ok: true } };
const session = (token: string, id: string = fixtureUser.id) => ({
  status: 200,
  body: { ok: true, accessToken: token, user: { ...fixtureUser, id } },
});

describe('the page keeps acting only as the user it shows', () => {
  let stub: ReturnType<typeof installFetchStub>;
  const sent = (path: string) => stub.calls.filter((c) => c.path === path);

  beforeEach(async () => {
    setAccessToken(null);
    stub = installFetchStub({});
    stub.setRoute('POST', '/api/auth/login', session('tok-mine'));
    await login({ email: 'a@example.test', password: 'pw' });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it.each(['GET', 'PUT'])('%s: another user after a 401 means no repeat', async (method) => {
    stub.setRoute(method, '/api/thing', EXPIRED, OK);
    stub.setRoute('POST', '/api/auth/refresh', session('tok-other', 'someone-else'));

    await expect(http('/api/thing', { method })).rejects.toMatchObject(ENDED);
    expect(sent('/api/thing')).toHaveLength(1);
    expect(getAccessToken()).toBeNull();
  });

  it('stays ended for the next request', async () => {
    stub.setRoute('GET', '/api/thing', EXPIRED, EXPIRED, OK);
    stub.setRoute('POST', '/api/auth/refresh', session('tok-other', 'someone-else'));

    await expect(http('/api/thing')).rejects.toMatchObject(ENDED);
    await expect(http('/api/thing')).rejects.toMatchObject(ENDED);
    expect(sent('/api/thing').map((c) => c.headers['authorization'])).toEqual([
      'Bearer tok-mine',
      undefined,
    ]);
  });

  it('a background refresh never hands out the other token', async () => {
    stub.setRoute('POST', '/api/auth/refresh', session('tok-other', 'someone-else'));

    await expect(refreshSession()).rejects.toMatchObject(ENDED);
    expect(getAccessToken()).toBeNull();
  });

  it('several requests share one refresh and none is repeated', async () => {
    stub.setRoute('GET', '/api/one', EXPIRED, OK);
    stub.setRoute('GET', '/api/two', EXPIRED, OK);
    stub.setRoute('POST', '/api/auth/refresh', session('tok-other', 'someone-else'));

    const results = await Promise.allSettled([http('/api/one'), http('/api/two')]);

    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(sent('/api/auth/refresh')).toHaveLength(1);
    expect([...sent('/api/one'), ...sent('/api/two')]).toHaveLength(2);
  });

  it('the same user is repeated with the new token', async () => {
    stub.setRoute('PUT', '/api/thing', EXPIRED, OK);
    stub.setRoute('POST', '/api/auth/refresh', session('tok-new'));

    await expect(http('/api/thing', { method: 'PUT' })).resolves.toEqual({ ok: true });
    expect(sent('/api/thing')[1].headers['authorization']).toBe('Bearer tok-new');
  });

  it('a restored session binds the user too', async () => {
    setAccessToken(null);
    stub.setRoute('POST', '/api/auth/refresh', session('tok-mine'), session('tok-other', 'someone-else'));

    await restoreSession();
    await expect(refreshSession()).rejects.toMatchObject(ENDED);
  });

  it('deleteAccount sends no DELETE when the time limit runs out during the refresh', async () => {
    const controller = new AbortController();
    stub.setRoute('POST', '/api/auth/refresh', () => {
      controller.abort();
      return session('tok-mine');
    });
    stub.setRoute('DELETE', '/api/users/me', OK);

    await expect(deleteAccount(fixtureUser.id, 'pw', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(sent('/api/users/me')).toHaveLength(0);
  });

  describe('requests that outlive the session', () => {
    const gate = <T,>(value: T) => {
      let open!: () => void;
      const promise = new Promise<T>((resolve) => (open = () => resolve(value)));
      return { reply: () => promise, open: () => open() };
    };
    const loginAs = (token: string, id: string) => {
      stub.setRoute('POST', '/api/auth/login', session(token, id));
      return login({ email: 'b@example.test', password: 'pw' });
    };

    it('a PUT in flight when the session ends is not repeated', async () => {
      const first = gate(EXPIRED);
      stub.setRoute('PUT', '/api/thing', first.reply, OK);
      stub.setRoute('POST', '/api/auth/refresh', session('tok-other', 'someone-else'));
      const request = http('/api/thing', { method: 'PUT' });

      setAccessToken(null);
      first.open();

      await expect(request).rejects.toMatchObject(ENDED);
      expect(sent('/api/thing')).toHaveLength(1);
      expect(sent('/api/auth/refresh')).toHaveLength(0);
      expect(getAccessToken()).toBeNull();
    });

    it('a session that ends during the refresh stores no token and repeats nothing', async () => {
      const refresh = gate(session('tok-other', 'someone-else'));
      stub.setRoute('PUT', '/api/thing', EXPIRED, OK);
      stub.setRoute('POST', '/api/auth/refresh', refresh.reply);
      const request = http('/api/thing', { method: 'PUT' });
      await vi.waitFor(() => expect(sent('/api/auth/refresh')).toHaveLength(1));

      setAccessToken(null);
      refresh.open();

      await expect(request).rejects.toMatchObject(ENDED);
      expect(sent('/api/thing')).toHaveLength(1);
      expect(getAccessToken()).toBeNull();
    });

    it('a login as someone else during a request keeps their token', async () => {
      const first = gate(EXPIRED);
      stub.setRoute('PUT', '/api/thing', first.reply, OK);
      stub.setRoute('POST', '/api/auth/refresh', session('tok-b', 'user-b'));
      const request = http('/api/thing', { method: 'PUT' });

      await loginAs('tok-b', 'user-b');
      first.open();

      await expect(request).rejects.toMatchObject(ENDED);
      expect(sent('/api/thing')).toHaveLength(1);
      expect(getAccessToken()).toBe('tok-b');
    });

    it('a login as someone else during the refresh keeps their token', async () => {
      const refresh = gate(session('tok-mine-new'));
      stub.setRoute('PUT', '/api/thing', EXPIRED, OK);
      stub.setRoute('POST', '/api/auth/refresh', refresh.reply);
      const request = http('/api/thing', { method: 'PUT' });
      await vi.waitFor(() => expect(sent('/api/auth/refresh')).toHaveLength(1));

      await loginAs('tok-b', 'user-b');
      refresh.open();

      await expect(request).rejects.toMatchObject(ENDED);
      expect(sent('/api/thing')).toHaveLength(1);
      expect(getAccessToken()).toBe('tok-b');
    });

    it('the first load after F5 and a new login still work', async () => {
      setAccessToken(null);
      stub.setRoute('POST', '/api/auth/refresh', session('tok-restored'));
      await restoreSession();
      expect(getAccessToken()).toBe('tok-restored');

      setAccessToken(null);
      await loginAs('tok-b', 'user-b');
      expect(getAccessToken()).toBe('tok-b');
    });
  });
});
