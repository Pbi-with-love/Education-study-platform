import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeSocket } from '../helpers/fake-socket';

const fakeSocket = createFakeSocket();
const ioMock = vi.fn((..._args: unknown[]) => fakeSocket);

vi.mock('socket.io-client', () => ({
  io: (...args: unknown[]) => ioMock(...args),
}));

import { setAccessToken } from '../../src/lib/http';
import { disconnectSocket, getSocket } from '../../src/lib/socket';

describe('lib/socket characterization', () => {
  beforeEach(() => {
    fakeSocket.reset();
    ioMock.mockClear();
    setAccessToken(null);
  });

  afterEach(() => {
    disconnectSocket();
    setAccessToken(null);
  });

  it('throws when no access token is present', () => {
    expect(() => getSocket()).toThrow('Access token is required for realtime features.');
    expect(ioMock).not.toHaveBeenCalled();
  });

  it('creates socket once with websocket transport, sets auth.token, connects, and disconnects', () => {
    setAccessToken('tok-alpha');
    const s1 = getSocket();

    expect(s1).toBe(fakeSocket);
    expect(ioMock).toHaveBeenCalledTimes(1);
    expect(ioMock).toHaveBeenCalledWith(expect.any(String), {
      autoConnect: false,
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    expect(fakeSocket.auth).toEqual({ token: 'tok-alpha' });
    expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
    expect(fakeSocket.connected).toBe(true);

    // Calling again refreshes auth.token without calling io() a second time
    setAccessToken('tok-beta');
    const s2 = getSocket();
    expect(s2).toBe(fakeSocket);
    expect(ioMock).toHaveBeenCalledTimes(1);
    expect(fakeSocket.auth).toEqual({ token: 'tok-beta' });
    expect(fakeSocket.connect).toHaveBeenCalledTimes(1);

    // Disconnects when connected
    disconnectSocket();
    expect(fakeSocket.disconnect).toHaveBeenCalledTimes(1);
    expect(fakeSocket.connected).toBe(false);

    // Subsequent getSocket reconnects
    getSocket();
    expect(fakeSocket.connect).toHaveBeenCalledTimes(2);
  });
});
