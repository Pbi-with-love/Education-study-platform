import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

import { setAccessToken } from '../../src/lib/http';
import { getPreference, setPreference } from '../../src/lib/preferences';
import { enterRoom, installAppStub } from '../helpers/app';

describe('Spec 030 review round 1: an ordinary lost session', () => {
  let stub: ReturnType<typeof installAppStub>;

  beforeEach(() => {
    fakeSocket.reset();
    window.localStorage.clear();
    stub = installAppStub();
  });

  afterEach(() => {
    toast.dismiss();
    setAccessToken(null);
    stub.restore();
  });

  it('keeps the saved preferences; only deleting the account erases them', async () => {
    const user = userEvent.setup();
    await enterRoom(user, fakeSocket);
    setPreference('focusMode', true);
    stub.setRoute('POST', '/api/auth/refresh', {
      status: 401,
      body: { ok: false, code: 'UNAUTHENTICATED', message: 'No session.' },
    });

    await act(async () => {
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
    });

    await waitFor(() => expect(window.location.pathname).toBe('/login'));
    expect(getPreference('focusMode', false)).toBe(true);
  });
});
