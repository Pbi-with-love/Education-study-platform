import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getAccessToken, http, setAccessToken } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';

describe('lib/http characterization', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken(null);
    stub = installFetchStub();
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('sends JSON content-type and Bearer authorization header when token is set', async () => {
    setAccessToken('tok-123');
    stub.setRoute('GET', '/api/test', { status: 200, body: { ok: true, value: 42 } });

    const data = await http('/api/test');

    expect(data).toEqual({ ok: true, value: 42 });
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].headers['content-type']).toBe('application/json');
    expect(stub.calls[0].headers['authorization']).toBe('Bearer tok-123');
  });

  it('parses an empty response body as {}', async () => {
    stub.setRoute('POST', '/api/empty', { status: 204, rawText: '' });

    const data = await http('/api/empty', { method: 'POST' });

    expect(data).toEqual({});
  });

  it('attaches .status and .data to thrown Error on non-ok response', async () => {
    stub.setRoute('GET', '/api/fail', {
      status: 403,
      body: { ok: false, message: 'Forbidden resource.' },
    });

    await expect(http('/api/fail')).rejects.toMatchObject({
      message: 'Forbidden resource.',
      status: 403,
      data: { ok: false, message: 'Forbidden resource.' },
    });
  });

  it('refreshes once and retries once on a 401 response', async () => {
    setAccessToken('expired-tok');
    stub.setRoute(
      'GET',
      '/api/protected',
      { status: 401, body: { ok: false, message: 'Invalid or expired access token.' } },
      { status: 200, body: { ok: true, secret: 'yes' } },
    );
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 200,
      body: { ok: true, accessToken: 'fresh-tok' },
    });

    const data = await http('/api/protected');

    expect(data).toEqual({ ok: true, secret: 'yes' });
    expect(getAccessToken()).toBe('fresh-tok');

    const refreshCalls = stub.calls.filter((c) => c.path === '/api/auth/refresh');
    expect(refreshCalls).toHaveLength(1);

    const protectedCalls = stub.calls.filter((c) => c.path === '/api/protected');
    expect(protectedCalls).toHaveLength(2);
    expect(protectedCalls[0].headers['authorization']).toBe('Bearer expired-tok');
    expect(protectedCalls[1].headers['authorization']).toBe('Bearer fresh-tok');
  });

  it('shares a single refresh promise across two concurrent 401 responses', async () => {
    setAccessToken('old-tok');
    let resolveRefresh!: (val: { status: number; body: unknown }) => void;
    const refreshPending = new Promise<{ status: number; body: unknown }>((resolve) => {
      resolveRefresh = resolve;
    });

    stub.setRoute(
      'GET',
      '/api/one',
      { status: 401, body: { ok: false, message: 'Expired' } },
      { status: 200, body: { ok: true, which: 1 } },
    );
    stub.setRoute(
      'GET',
      '/api/two',
      { status: 401, body: { ok: false, message: 'Expired' } },
      { status: 200, body: { ok: true, which: 2 } },
    );
    stub.setRoute('POST', '/api/auth/refresh', () => refreshPending);

    const p1 = http('/api/one');
    const p2 = http('/api/two');

    resolveRefresh({ status: 200, body: { ok: true, accessToken: 'shared-fresh' } });

    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toEqual({ ok: true, which: 1 });
    expect(r2).toEqual({ ok: true, which: 2 });
    expect(stub.calls.filter((c) => c.path === '/api/auth/refresh')).toHaveLength(1);
    expect(getAccessToken()).toBe('shared-fresh');
  });

  it('clears the access token and rethrows when refresh fails', async () => {
    setAccessToken('stale-tok');
    stub.setRoute('GET', '/api/protected', {
      status: 401,
      body: { ok: false, message: 'Expired' },
    });
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, message: 'Refresh session is no longer valid.' },
    });

    await expect(http('/api/protected')).rejects.toThrow('Refresh session is no longer valid.');
    expect(getAccessToken()).toBeNull();
  });

  it('does not refresh when skipAuthRetry is true', async () => {
    setAccessToken('tok-skip');
    stub.setRoute('POST', '/api/auth/login', {
      status: 401,
      body: { ok: false, message: 'Invalid credentials.' },
    });

    await expect(
      http('/api/auth/login', { method: 'POST', skipAuthRetry: true }),
    ).rejects.toMatchObject({
      message: 'Invalid credentials.',
      status: 401,
    });

    expect(stub.calls.filter((c) => c.path === '/api/auth/refresh')).toHaveLength(0);
  });
});
