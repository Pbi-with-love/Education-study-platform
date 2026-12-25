import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  getAccessToken,
  http,
  refreshSession,
  reportSuspension,
  setAccessToken,
  setRefusalListener,
  type Refusal,
} from '../../src/lib/http';
import { installFetchStub, type StubResponse } from '../helpers/fetch-stub';
import { fixtureUser } from '../helpers/fixtures';

const UNTIL = '2027-01-02T12:00:00.000Z';
const suspended = { status: 403, body: { ok: false, code: 'SUSPENDED', message: 'This account is suspended.', until: UNTIL } };
const ok = { status: 200, body: { ok: true } };
const session = { status: 200, body: { ok: true, accessToken: 'fresh', user: fixtureUser } };

let stub: ReturnType<typeof installFetchStub>;
let heard: Refusal[];

beforeEach(() => {
  // Opens the gate that the test before may have closed.
  setAccessToken('token', fixtureUser.id);
  heard = [];
  setRefusalListener((refusal) => heard.push(refusal));
  stub = installFetchStub({ 'GET /api/a': suspended, 'GET /api/ok': ok });
});

afterEach(() => {
  setRefusalListener(null);
  setAccessToken(null);
  stub.restore();
});

/** An answer that arrives when the test says so. */
function held(answer: StubResponse) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  return { handler: () => gate.then(() => answer), release: () => release() };
}

const code = (request: Promise<unknown>) =>
  request.then(
    () => 'good',
    (error: { code?: string }) => error.code,
  );

describe('a suspension', () => {
  it('is reported once for three refusals at once, with its end', async () => {
    await expect(Promise.all([code(http('/api/a')), code(http('/api/a')), code(http('/api/a'))])).resolves.toEqual(
      ['SUSPENDED', 'SUSPENDED', 'SUSPENDED'],
    );
    expect(heard).toEqual([{ code: 'SUSPENDED', until: UNTIL }]);
    expect(getAccessToken()).toBeNull();
  });

  it('stops every later request before fetch, and a 401 does not refresh', async () => {
    const slow = held({ status: 401, body: { ok: false } });
    stub.setRoute('GET', '/api/slow', slow.handler);
    const waiting = code(http('/api/slow'));
    await code(http('/api/a'));
    slow.release();
    await waiting;
    const sent = stub.calls.length;
    await expect(code(http('/api/ok'))).resolves.toBe('SUSPENDED');
    expect(stub.calls).toHaveLength(sent);
    expect(stub.calls.some((call) => call.path === '/api/auth/refresh')).toBe(false);
  });

  it('lets login, logout and a refresh through, and a new token opens the gate', async () => {
    await code(http('/api/a'));
    stub.setRoute('POST', '/api/auth/logout', ok);
    await expect(code(http('/api/auth/logout', { method: 'POST', skipAuthRetry: true }))).resolves.toBe('good');
    setAccessToken('another', 'user-9');
    await expect(code(http('/api/ok'))).resolves.toBe('good');
  });

  it('ignores a late refusal of the token before', async () => {
    const slow = held(suspended);
    stub.setRoute('GET', '/api/slow', slow.handler);
    const waiting = code(http('/api/slow'));
    setAccessToken(null);
    setAccessToken('next-user', 'user-9');
    slow.release();
    await expect(waiting).resolves.toBe('SUSPENDED');
    expect(heard).toEqual([]);
    expect(getAccessToken()).toBe('next-user');
  });

  it('comes from a refresh, again with each try', async () => {
    stub.setRoute('POST', '/api/auth/refresh', suspended);
    await code(refreshSession());
    await code(refreshSession());
    expect(heard).toEqual([
      { code: 'SUSPENDED', until: UNTIL },
      { code: 'SUSPENDED', until: UNTIL },
    ]);
  });

  it('comes from a refresh after a 401, and nothing is retried', async () => {
    stub.setRoute('GET', '/api/b', { status: 401, body: { ok: false } });
    stub.setRoute('POST', '/api/auth/refresh', suspended);
    await expect(code(http('/api/b'))).resolves.toBe('SUSPENDED');
    expect(heard).toHaveLength(1);
    expect(stub.calls.filter((call) => call.path === '/api/b')).toHaveLength(1);
  });

  it('a refresh that was on its way cannot undo it, and nothing is retried', async () => {
    const slow = held(session);
    stub.setRoute('GET', '/api/b', { status: 401, body: { ok: false } });
    stub.setRoute('POST', '/api/auth/refresh', slow.handler);
    const waiting = code(http('/api/b'));
    await expect.poll(() => stub.calls.some((call) => call.path === '/api/auth/refresh')).toBe(true);
    reportSuspension(null);
    slow.release();
    await expect(waiting).resolves.toBe('SUSPENDED');
    expect(getAccessToken()).toBeNull();
    expect(stub.calls.filter((call) => call.path === '/api/b')).toHaveLength(1);
  });

  it('is also what the socket reports', () => {
    reportSuspension(null);
    expect(heard).toEqual([{ code: 'SUSPENDED', until: null }]);
    expect(getAccessToken()).toBeNull();
  });
});

describe('other refusals', () => {
  it('reports NOT_ADMIN and keeps the session', async () => {
    stub.setRoute('GET', '/api/admin/x', { status: 403, body: { ok: false, code: 'NOT_ADMIN' } });
    await code(http('/api/admin/x'));
    expect(heard).toEqual([{ code: 'NOT_ADMIN' }]);
    await expect(code(http('/api/ok'))).resolves.toBe('good');
  });

  it('stays silent for every other code', async () => {
    for (const other of ['NOT_HOST', 'BANNED', 'INVALID_TARGET']) {
      stub.setRoute('GET', '/api/c', { status: 403, body: { ok: false, code: other } });
      await code(http('/api/c'));
    }
    expect(heard).toEqual([]);
    expect(getAccessToken()).toBe('token');
  });
});
