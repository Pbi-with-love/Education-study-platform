import { act, waitFor } from '@testing-library/react';
import { renderHook } from '../helpers/render';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { useLobby } from '../../src/features/study-room/hooks/useLobby';
import { installFetchStub } from '../helpers/fetch-stub';
import { fixtureLastSession, fixtureLobby, fixtureUser } from '../helpers/fixtures';

describe('bugfix/last-session', () => {
  let stub: ReturnType<typeof installFetchStub>;

  beforeEach(() => {
    setAccessToken('tok');
    stub = installFetchStub({
      'GET /api/rooms': { status: 200, body: fixtureLobby },
      'GET /api/users/last-session': { status: 200, body: fixtureLastSession },
    });
  });

  afterEach(() => {
    setAccessToken(null);
    stub.restore();
  });

  it('clears lastSession when GET /api/users/last-session returns { ok: true, room: null } and keeps previous value on 500', async () => {
    stub.setRoute(
      'GET',
      '/api/users/last-session',
      { status: 200, body: fixtureLastSession },
      { status: 500, body: { ok: false, message: 'Internal Server Error' } },
      { status: 200, body: { ok: true, room: null } },
      { status: 500, body: { ok: false, message: 'Internal Server Error' } },
    );

    const { result } = renderHook(() => useLobby({ currentUser: fixtureUser }));

    // 1st response: fixtureLastSession
    await waitFor(() => {
      expect(result.current.lastSession?.id).toBe(fixtureLastSession.room.id);
    });

    // 2nd response: 500 keeps previous non-null value
    await act(async () => {
      await result.current.loadLobby();
    });
    expect(result.current.lastSession?.id).toBe(fixtureLastSession.room.id);

    // 3rd response: { ok: true, room: null } clears lastSession
    await act(async () => {
      await result.current.loadLobby();
    });
    expect(result.current.lastSession).toBeNull();

    // 4th response: 500 keeps previous null value
    await act(async () => {
      await result.current.loadLobby();
    });
    expect(result.current.lastSession).toBeNull();
  });
});
