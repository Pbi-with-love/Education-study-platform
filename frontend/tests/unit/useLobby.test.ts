import { waitFor } from '@testing-library/react';
import { renderHook } from '../helpers/render';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setAccessToken } from '../../src/lib/http';
import { useLobby } from '../../src/features/study-room/hooks/useLobby';
import { installFetchStub } from '../helpers/fetch-stub';
import { fixtureLastSession, fixtureLobby, fixtureUser } from '../helpers/fixtures';

describe('hooks/useLobby', () => {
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

  it('loads lobby and last session when currentUser is provided', async () => {
    const { result } = renderHook(() => useLobby({ currentUser: fixtureUser }));

    await waitFor(() => {
      expect(result.current.lobby.publicRooms).toHaveLength(1);
      expect(result.current.lobby.history).toHaveLength(1);
      expect(result.current.lastSession?.id).toBe(fixtureLastSession.room.id);
    });
  });

  it('does not fetch when currentUser is null', () => {
    renderHook(() => useLobby({ currentUser: null }));
    expect(stub.calls).toHaveLength(0);
  });
});
