import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, refreshSession, setAccessToken, type HttpError } from '../../src/lib/http';
import { getTimeZone } from '../../src/lib/timeZone';
import { login, register, restoreSession } from '../../src/services/authService';
import { installFetchStub } from '../helpers/fetch-stub';
import { fixtureUser } from '../helpers/fixtures';

function mockResolvedTimeZone(tz: string | undefined) {
  const original = Intl.DateTimeFormat;
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((...args) => {
    const instance = new original(...args);
    vi.spyOn(instance, 'resolvedOptions').mockReturnValue({
      ...instance.resolvedOptions(),
      timeZone: tz as string,
    });
    return instance;
  });
}

describe('time zone and X-Request-Id', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken('initial-token');
    stub = installFetchStub({
      'POST /api/auth/login': { status: 200, body: { ok: true, accessToken: 'tok-1', user: fixtureUser } },
      'POST /api/auth/register': { status: 201, body: { ok: true, accessToken: 'tok-2', user: fixtureUser } },
      'POST /api/auth/refresh': { status: 200, body: { ok: true, accessToken: 'tok-3', user: fixtureUser } },
      'GET /api/auth/me': { status: 200, body: { ok: true, user: fixtureUser } },
    });
  });

  afterEach(() => {
    stub.restore();
    vi.restoreAllMocks();
    setAccessToken(null);
  });

  it('reads the browser time zone and returns undefined when missing or throwing', () => {
    mockResolvedTimeZone('Asia/Ho_Chi_Minh');
    expect(getTimeZone()).toBe('Asia/Ho_Chi_Minh');

    vi.restoreAllMocks();
    mockResolvedTimeZone('');
    expect(getTimeZone()).toBeUndefined();

    vi.restoreAllMocks();
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('no intl');
    });
    expect(getTimeZone()).toBeUndefined();
  });

  it('sends timeZone in login, register, restore, refresh after 401, and reconnect refresh', async () => {
    mockResolvedTimeZone('Europe/Berlin');

    await login({ email: 'alex@example.com', password: 'password123' });
    await register({ email: 'new@example.com', password: 'password123', displayName: 'New User' });
    await restoreSession();
    await refreshSession();

    stub.setRoute(
      'GET',
      '/api/auth/me',
      { status: 401, body: { ok: false, code: 'UNAUTHENTICATED', message: 'Expired' } },
      { status: 200, body: { ok: true, user: fixtureUser } },
    );
    await http('/api/auth/me');

    const authCalls = stub.calls.filter((c) =>
      ['/api/auth/login', '/api/auth/register', '/api/auth/refresh'].includes(c.path),
    );
    expect(authCalls).toHaveLength(5);
    for (const call of authCalls) {
      expect(call.jsonBody).toMatchObject({ timeZone: 'Europe/Berlin' });
    }
  });

  it('omits timeZone key when browser reports no time zone', async () => {
    mockResolvedTimeZone('');

    await login({ email: 'alex@example.com', password: 'password123' });
    await register({ email: 'new@example.com', password: 'password123' });
    await restoreSession();

    const authCalls = stub.calls.filter((c) =>
      ['/api/auth/login', '/api/auth/register', '/api/auth/refresh'].includes(c.path),
    );
    expect(authCalls).toHaveLength(3);
    for (const call of authCalls) {
      expect(call.jsonBody).not.toHaveProperty('timeZone');
    }
  });

  it('keeps X-Request-Id on HttpError from http() and from a failed refresh', async () => {
    stub.setRoute('GET', '/api/fail', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Boom' },
      headers: { 'x-request-id': 'req-abc-123' },
    });

    let caughtHttp: HttpError | undefined;
    try {
      await http('/api/fail', { skipAuthRetry: true });
    } catch (err) {
      caughtHttp = err as HttpError;
    }
    expect(caughtHttp?.code).toBe('INTERNAL');
    expect(caughtHttp?.requestId).toBe('req-abc-123');

    stub.setRoute('POST', '/api/auth/refresh', {
      status: 500,
      body: { ok: false, code: 'INTERNAL', message: 'Refresh boom' },
      headers: { 'x-request-id': 'req-ref-456' },
    });

    let caughtRefresh: HttpError | undefined;
    try {
      await refreshSession();
    } catch (err) {
      caughtRefresh = err as HttpError;
    }
    expect(caughtRefresh?.code).toBe('INTERNAL');
    expect(caughtRefresh?.requestId).toBe('req-ref-456');
  });
});
