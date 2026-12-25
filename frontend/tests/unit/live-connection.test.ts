import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UnlockedAchievement } from '@nexus/contracts';
import type { TypedSocket } from '../../src/lib/socket';
import { createLiveConnection } from '../../src/features/live/liveConnection';
import { createFakeSocket, type FakeSocket } from '../helpers/fake-socket';

function makeHttpError(status: number, message: string, code?: string) {
  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = status;
  if (code !== undefined) err.code = code;
  return err;
}

const SAMPLE_AWARD: UnlockedAchievement = {
  code: 'FIRST_ROOM',
  name: 'First Room',
  description: 'Joined your first study room.',
  rarity: 'common',
};

describe('features/live/liveConnection', () => {
  let sockets: FakeSocket[];
  let token: string | null;
  let refreshMock: ReturnType<typeof vi.fn<() => Promise<{ accessToken: string }>>>;

  function latestSocket(): FakeSocket {
    const sock = sockets[sockets.length - 1];
    if (!sock) throw new Error('Expected at least one socket');
    return sock;
  }

  function setup(connectMode: 'auto' | 'manual' = 'manual') {
    const conn = createLiveConnection({
      createSocket: () => {
        const s = createFakeSocket();
        s.connectMode = connectMode;
        sockets.push(s);
        return s as unknown as TypedSocket;
      },
      refreshSession: refreshMock,
      getAccessToken: () => token,
    });
    return conn;
  }

  function connectCurrent(stableMs = 10_000) {
    const s = latestSocket();
    s.connected = true;
    s.active = true;
    s.trigger('connect');
    if (stableMs > 0) {
      vi.advanceTimersByTime(stableMs);
    }
    return s;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    sockets = [];
    token = 'tok-initial';
    refreshMock = vi.fn(async () => {
      token = 'tok-refreshed';
      return { accessToken: 'tok-refreshed' };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('connects with current token, sends no events, and fires reconnect listeners only after reconnects', () => {
    const conn = setup('manual');
    const onReconnect = vi.fn();
    const offReconnect = conn.onReconnect(onReconnect);

    conn.start();
    const sock = latestSocket();
    expect(sock.auth).toEqual({ token: 'tok-initial' });
    expect(sock.connect).toHaveBeenCalledTimes(1);
    expect(sock.emitted).toHaveLength(0);

    // First connect must NOT trigger reconnect listeners
    connectCurrent();
    expect(onReconnect).not.toHaveBeenCalled();
    expect(sock.emitted).toHaveLength(0);

    // Drop and reconnect -> MUST trigger reconnect listeners
    sock.connected = false;
    sock.trigger('disconnect', 'transport close');
    expect(sock.connect).toHaveBeenCalledTimes(2);
    connectCurrent();
    expect(onReconnect).toHaveBeenCalledTimes(1);
    expect(sock.emitted).toHaveLength(0);

    // Unsubscribe reconnect listener -> not called on next reconnect
    offReconnect();
    sock.connected = false;
    sock.trigger('disconnect', 'transport close');
    connectCurrent();
    expect(onReconnect).toHaveBeenCalledTimes(1);

    conn.stop();
    expect(sock.totalListenerCount()).toBe(0);
  });

  it('delivers server events to listeners and removes them on unsubscribe or stop', () => {
    const conn = setup('auto');
    const handler = vi.fn();
    const off = conn.on('achievement:unlocked', handler);

    conn.start();
    const sock = latestSocket();
    sock.trigger('achievement:unlocked', SAMPLE_AWARD);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(SAMPLE_AWARD);

    off();
    expect(sock.listenerCount('achievement:unlocked')).toBe(0);
    sock.trigger('achievement:unlocked', SAMPLE_AWARD);
    expect(handler).toHaveBeenCalledTimes(1);

    // Register another listener and verify stop() leaves zero listeners
    const handler2 = vi.fn();
    conn.on('achievement:unlocked', handler2);
    expect(sock.listenerCount('achievement:unlocked')).toBe(1);

    conn.stop();
    expect(sock.totalListenerCount()).toBe(0);
  });

  it('retries after a drop at once, then 1, 2, 5, 10, 10 s, resets after connect, and retries at once on online with no overlap', async () => {
    const conn = setup('manual');
    conn.start();
    const sock = connectCurrent();
    expect(sock.connect).toHaveBeenCalledTimes(1);

    // Drop -> immediate attempt (0 ms)
    sock.connected = false;
    sock.trigger('disconnect', 'transport close');
    expect(sock.connect).toHaveBeenCalledTimes(2);
    expect(refreshMock).not.toHaveBeenCalled();

    // Browser online while attempt is in flight -> no second attempt
    window.dispatchEvent(new Event('online'));
    expect(sock.connect).toHaveBeenCalledTimes(2);

    // Attempt fails (network error: active === true) -> wait 1 s
    sock.active = true;
    sock.trigger('connect_error', new Error('network'));
    await vi.advanceTimersByTimeAsync(999);
    expect(sock.connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(sock.connect).toHaveBeenCalledTimes(3);

    // Fail -> wait 2 s
    sock.active = true;
    sock.trigger('connect_error', new Error('network'));
    await vi.advanceTimersByTimeAsync(1999);
    expect(sock.connect).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(sock.connect).toHaveBeenCalledTimes(4);

    // Fail -> wait 5 s
    sock.active = true;
    sock.trigger('connect_error', new Error('network'));
    await vi.advanceTimersByTimeAsync(4999);
    expect(sock.connect).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect(sock.connect).toHaveBeenCalledTimes(5);

    // Fail -> wait 10 s
    sock.active = true;
    sock.trigger('connect_error', new Error('network'));
    await vi.advanceTimersByTimeAsync(9999);
    expect(sock.connect).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(sock.connect).toHaveBeenCalledTimes(6);

    // Fail -> wait 10 s again
    sock.active = true;
    sock.trigger('connect_error', new Error('network'));
    await vi.advanceTimersByTimeAsync(9999);
    expect(sock.connect).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(1);
    expect(sock.connect).toHaveBeenCalledTimes(7);

    // Fail, then online fires before 10 s -> immediate attempt
    sock.active = true;
    sock.trigger('connect_error', new Error('network'));
    await vi.advanceTimersByTimeAsync(500);
    expect(sock.connect).toHaveBeenCalledTimes(7);
    window.dispatchEvent(new Event('online'));
    expect(sock.connect).toHaveBeenCalledTimes(8);

    // Reconnect succeeds -> backoff resets to at once, then 1 s
    connectCurrent();
    sock.connected = false;
    sock.trigger('disconnect', 'transport close');
    expect(sock.connect).toHaveBeenCalledTimes(9);
    sock.active = true;
    sock.trigger('connect_error', new Error('network'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(sock.connect).toHaveBeenCalledTimes(10);

    conn.stop();
  });

  describe('refused handshake (connect_error with active === false)', () => {
    it('good refresh: refreshes once and retries with the new token; stops if refused again', async () => {
      const conn = setup('manual');
      conn.start();
      const sock = latestSocket();
      expect(sock.connect).toHaveBeenCalledTimes(1);

      sock.active = false;
      sock.trigger('connect_error', new Error('Socket authentication failed.'));
      await vi.advanceTimersByTimeAsync(0);

      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(sock.auth).toEqual({ token: 'tok-refreshed' });
      expect(sock.connect).toHaveBeenCalledTimes(2);

      // If refused a second time even with the fresh token, stop silently without looping
      sock.active = false;
      sock.trigger('connect_error', new Error('Socket authentication failed.'));
      await vi.advanceTimersByTimeAsync(20_000);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(sock.connect).toHaveBeenCalledTimes(2);
      expect(sock.totalListenerCount()).toBe(0);
    });

    it.each([401, 403] as const)(
      'refresh %i: stops silently, makes no further attempts, and leaves no listeners',
      async (status) => {
        refreshMock.mockRejectedValueOnce(makeHttpError(status, 'Auth rejected'));
        const conn = setup('manual');
        conn.start();
        const sock = latestSocket();

        sock.active = false;
        sock.trigger('connect_error', new Error('Socket authentication failed.'));
        await vi.advanceTimersByTimeAsync(0);

        expect(refreshMock).toHaveBeenCalledTimes(1);
        expect(sock.connect).toHaveBeenCalledTimes(1);
        expect(sock.totalListenerCount()).toBe(0);

        // Waiting and firing online do nothing
        await vi.advanceTimersByTimeAsync(20_000);
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(0);
        expect(refreshMock).toHaveBeenCalledTimes(1);
        expect(sock.connect).toHaveBeenCalledTimes(1);
      },
    );

    it('failed refresh (500 / network): continues with drop backoff and online until refresh succeeds', async () => {
      refreshMock
        .mockRejectedValueOnce(makeHttpError(500, 'Server down', 'INTERNAL'))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockImplementationOnce(async () => {
          token = 'tok-recovered';
          return { accessToken: 'tok-recovered' };
        });

      const conn = setup('manual');
      conn.start();
      const sock = latestSocket();

      sock.active = false;
      sock.trigger('connect_error', new Error('Socket authentication failed.'));
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(sock.connect).toHaveBeenCalledTimes(1);

      // 1 s backoff -> second refresh fails with network error
      await vi.advanceTimersByTimeAsync(999);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(refreshMock).toHaveBeenCalledTimes(2);
      expect(sock.connect).toHaveBeenCalledTimes(1);

      // online triggers third refresh immediately -> succeeds and connects with new token
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(3);
      expect(sock.auth).toEqual({ token: 'tok-recovered' });
      expect(sock.connect).toHaveBeenCalledTimes(2);

      conn.stop();
    });

    it('resets handshakeRefreshed after a network failure so a later refused handshake refreshes again', async () => {
      let refreshCount = 0;
      refreshMock.mockImplementation(async () => {
        refreshCount += 1;
        token = `tok-fresh-${refreshCount}`;
        return { accessToken: token };
      });

      const conn = setup('manual');
      conn.start();
      const sock = latestSocket();
      expect(sock.connect).toHaveBeenCalledTimes(1);

      // First refused handshake -> refreshes once and tries with tok-fresh-1
      sock.active = false;
      sock.trigger('connect_error', new Error('Socket authentication failed.'));
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(sock.auth).toEqual({ token: 'tok-fresh-1' });
      expect(sock.connect).toHaveBeenCalledTimes(2);

      // Network fails while trying to connect -> backs off 1 s and clears handshakeRefreshed
      sock.active = true;
      sock.trigger('connect_error', new Error('network'));
      await vi.advanceTimersByTimeAsync(1_000);
      expect(sock.connect).toHaveBeenCalledTimes(3);

      // By now tok-fresh-1 has expired, so the next handshake is refused -> must refresh again, not stop
      sock.active = false;
      sock.trigger('connect_error', new Error('Socket authentication failed.'));
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(2);
      expect(sock.auth).toEqual({ token: 'tok-fresh-2' });
      expect(sock.connect).toHaveBeenCalledTimes(4);

      conn.stop();
    });
  });

  describe('closed by the server (disconnect: io server disconnect)', () => {
    it('good refresh: refreshes at once and reconnects with a fresh token each time', async () => {
      let refreshCount = 0;
      refreshMock.mockImplementation(async () => {
        refreshCount += 1;
        token = `tok-fresh-${refreshCount}`;
        return { accessToken: token };
      });

      const conn = setup('manual');
      const onReconnect = vi.fn();
      conn.onReconnect(onReconnect);
      conn.start();
      const sock = connectCurrent();

      // First server disconnect -> fresh token
      sock.connected = false;
      sock.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(sock.auth).toEqual({ token: 'tok-fresh-1' });
      expect(sock.connect).toHaveBeenCalledTimes(2);
      connectCurrent();
      expect(onReconnect).toHaveBeenCalledTimes(1);

      // Second server disconnect -> fresh token again
      sock.connected = false;
      sock.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(2);
      expect(sock.auth).toEqual({ token: 'tok-fresh-2' });
      expect(sock.connect).toHaveBeenCalledTimes(3);
      connectCurrent();
      expect(onReconnect).toHaveBeenCalledTimes(2);

      conn.stop();
    });

    it.each([401, 403] as const)(
      'refresh %i: stops silently, makes no further attempts, and leaves no listeners',
      async (status) => {
        refreshMock.mockRejectedValueOnce(makeHttpError(status, 'Session invalid'));
        const conn = setup('manual');
        conn.start();
        const sock = connectCurrent();

        sock.connected = false;
        sock.trigger('disconnect', 'io server disconnect');
        await vi.advanceTimersByTimeAsync(0);

        expect(refreshMock).toHaveBeenCalledTimes(1);
        expect(sock.connect).toHaveBeenCalledTimes(1);
        expect(sock.totalListenerCount()).toBe(0);

        await vi.advanceTimersByTimeAsync(20_000);
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(0);
        expect(refreshMock).toHaveBeenCalledTimes(1);
        expect(sock.connect).toHaveBeenCalledTimes(1);
      },
    );

    it('failed refresh: continues with drop backoff (1, 2, 5, 10 s) and online until refresh succeeds', async () => {
      refreshMock
        .mockRejectedValueOnce(makeHttpError(503, 'Unavailable'))
        .mockRejectedValueOnce(makeHttpError(500, 'Still down'))
        .mockImplementationOnce(async () => {
          token = 'tok-after-500';
          return { accessToken: 'tok-after-500' };
        });

      const conn = setup('manual');
      conn.start();
      const sock = connectCurrent();

      sock.connected = false;
      sock.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(sock.connect).toHaveBeenCalledTimes(1);

      // 1 s backoff
      await vi.advanceTimersByTimeAsync(1000);
      expect(refreshMock).toHaveBeenCalledTimes(2);
      expect(sock.connect).toHaveBeenCalledTimes(1);

      // 2 s backoff
      await vi.advanceTimersByTimeAsync(1999);
      expect(refreshMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(refreshMock).toHaveBeenCalledTimes(3);
      expect(sock.auth).toEqual({ token: 'tok-after-500' });
      expect(sock.connect).toHaveBeenCalledTimes(2);

      conn.stop();
    });

    it('uses backoff when the server accepts and closes before the connection is stable, and retries at once once stable', async () => {
      let refreshCount = 0;
      refreshMock.mockImplementation(async () => {
        refreshCount += 1;
        token = `tok-loop-${refreshCount}`;
        return { accessToken: token };
      });

      const conn = setup('manual');
      conn.start();
      // Connected for 0 ms (not stable) -> immediate server close must wait 1 s
      const sock = connectCurrent(0);
      sock.connected = false;
      sock.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(999);
      expect(refreshMock).toHaveBeenCalledTimes(0);
      expect(sock.connect).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(sock.connect).toHaveBeenCalledTimes(2);

      // Accepted and closed immediately again -> waits 2 s
      connectCurrent(0);
      sock.connected = false;
      sock.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(1999);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(refreshMock).toHaveBeenCalledTimes(2);
      expect(sock.connect).toHaveBeenCalledTimes(3);

      // Accepted and closed immediately again -> waits 5 s
      connectCurrent(0);
      sock.connected = false;
      sock.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(4999);
      expect(refreshMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(refreshMock).toHaveBeenCalledTimes(3);
      expect(sock.connect).toHaveBeenCalledTimes(4);

      // Stays connected for 10 s (stable) -> next server close retries at once (0 ms)
      connectCurrent(10_000);
      sock.connected = false;
      sock.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(4);
      expect(sock.connect).toHaveBeenCalledTimes(5);

      conn.stop();
    });
  });

  describe('stop() during each step', () => {
    it('stop while connected disconnects and leaves zero listeners', () => {
      const conn = setup('manual');
      conn.start();
      const sock = connectCurrent();

      conn.stop();
      expect(sock.disconnect).toHaveBeenCalledTimes(1);
      expect(sock.totalListenerCount()).toBe(0);
    });

    it('stop while connecting ignores late connect/error and leaves zero listeners', () => {
      const conn = setup('manual');
      const onReconnect = vi.fn();
      conn.onReconnect(onReconnect);
      conn.start();
      const sock = latestSocket();

      conn.stop();
      expect(sock.totalListenerCount()).toBe(0);

      // Late events have no effect
      sock.trigger('connect');
      sock.trigger('connect_error', new Error('late'));
      expect(onReconnect).not.toHaveBeenCalled();
    });

    it('stop while awaiting refreshSession ignores both resolve and reject and does not reconnect', async () => {
      let resolveRefresh!: (val: { accessToken: string }) => void;
      refreshMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          }),
      );

      const conn = setup('manual');
      conn.start();
      const sock = connectCurrent();

      sock.connected = false;
      sock.trigger('disconnect', 'io server disconnect');
      expect(refreshMock).toHaveBeenCalledTimes(1);

      // Online while refresh is in flight must not start a second refresh
      window.dispatchEvent(new Event('online'));
      expect(refreshMock).toHaveBeenCalledTimes(1);

      // Stop before refresh resolves
      conn.stop();
      expect(sock.totalListenerCount()).toBe(0);

      resolveRefresh({ accessToken: 'tok-late' });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sock.connect).toHaveBeenCalledTimes(1);

      // Now test stop while refresh rejects
      let rejectRefresh!: (err: Error) => void;
      refreshMock.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectRefresh = reject;
          }),
      );
      conn.start();
      const sock2 = connectCurrent();
      sock2.connected = false;
      sock2.trigger('disconnect', 'io server disconnect');
      conn.stop();
      rejectRefresh(makeHttpError(500, 'late fail'));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sock2.connect).toHaveBeenCalledTimes(1);
      expect(sock2.totalListenerCount()).toBe(0);
    });

    it('stop while waiting on a backoff timer cancels timer and online listener', async () => {
      const conn = setup('manual');
      conn.start();
      const sock = connectCurrent();

      sock.connected = false;
      sock.trigger('disconnect', 'transport close');
      expect(sock.connect).toHaveBeenCalledTimes(2);
      sock.active = true;
      sock.trigger('connect_error', new Error('network'));

      conn.stop();
      expect(sock.totalListenerCount()).toBe(0);

      await vi.advanceTimersByTimeAsync(30_000);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(0);
      expect(sock.connect).toHaveBeenCalledTimes(2);
    });
  });
});
