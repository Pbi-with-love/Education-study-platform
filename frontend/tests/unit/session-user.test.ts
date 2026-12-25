import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
});
