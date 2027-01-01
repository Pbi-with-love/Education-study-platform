import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccessToken, refreshSession, setAccessToken, type HttpError } from '../../src/lib/http';
import { installFetchStub } from '../helpers/fetch-stub';
import { fixtureUser } from '../helpers/fixtures';

describe('lib/http refreshSession', () => {
  let stub: ReturnType<typeof installFetchStub>;
  const originalLocks = (navigator as unknown as { locks?: unknown }).locks;

  beforeEach(() => {
    setAccessToken(null);
    stub = installFetchStub({});
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
    Object.defineProperty(navigator, 'locks', {
      value: originalLocks,
      configurable: true,
      writable: true,
    });
  });

  it('deduplicates parallel callers into one POST /api/auth/refresh request', async () => {
    let resolveFetch!: (val: { status: number; body: unknown }) => void;
    stub.setRoute(
      'POST',
      '/api/auth/refresh',
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const p1 = refreshSession();
    const p2 = refreshSession();
    const p3 = refreshSession();

    await vi.waitFor(() => expect(resolveFetch).toBeTypeOf('function'));
    resolveFetch({
      status: 200,
      body: { ok: true, accessToken: 'shared-tok', user: fixtureUser },
    });

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1.accessToken).toBe('shared-tok');
    expect(r2.accessToken).toBe('shared-tok');
    expect(r3.accessToken).toBe('shared-tok');
    expect(getAccessToken()).toBe('shared-tok');
    expect(stub.calls.filter((c) => c.path === '/api/auth/refresh')).toHaveLength(1);
  });

  it('rejects with an error carrying status, code, and server message', async () => {
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 403,
      body: { ok: false, code: 'SUSPENDED', message: 'Account is suspended.' },
    });

    let caught: HttpError | undefined;
    try {
      await refreshSession();
    } catch (err) {
      caught = err as HttpError;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught?.status).toBe(403);
    expect(caught?.code).toBe('SUSPENDED');
    expect(caught?.message).toBe('Account is suspended.');
  });

  it('uses navigator.locks.request("nexus-refresh", ...) when navigator.locks is present', async () => {
    const requestMock = vi.fn(async (_name: string, callback: () => Promise<unknown>) => callback());
    Object.defineProperty(navigator, 'locks', {
      value: { request: requestMock },
      configurable: true,
      writable: true,
    });

    stub.setRoute('POST', '/api/auth/refresh', {
      status: 200,
      body: { ok: true, accessToken: 'locked-tok', user: fixtureUser },
    });

    const res = await refreshSession();
    expect(res.accessToken).toBe('locked-tok');
    expect(requestMock).toHaveBeenCalledTimes(1);
    expect(requestMock).toHaveBeenCalledWith('nexus-refresh', expect.any(Function));
  });
});
