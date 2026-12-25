import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AckResult, ParticipantStatus, RoomSnapshot } from '@nexus/contracts';
import type { TypedSocket } from '../../src/lib/socket';
import {
  createRoomConnection,
  type RoomEndReason,
} from '../../src/features/room/state/roomConnection';
import type { RoomAction } from '../../src/features/room/state/roomReducer';
import { createFakeSocket, type FakeSocket } from '../helpers/fake-socket';
import { fixturePublicRoom, fixtureSnapshot } from '../helpers/fixtures';

function makeError(status: number, message: string, code?: string) {
  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = status;
  if (code !== undefined) err.code = code;
  return err;
}

describe('features/room/state/roomConnection', () => {
  let fakeSocket: FakeSocket;
  let token: string | null;
  let mediaState: { isMicOn: boolean; isCameraOn: boolean };
  let myStatus: ParticipantStatus;
  let sessionId: string;
  let refreshMock: ReturnType<typeof vi.fn<() => Promise<{ accessToken: string }>>>;
  let dispatched: RoomAction[];
  let ended: RoomEndReason[];
  let toasts: string[];
  let snapshotsApplied: RoomSnapshot[];

  function setup(opts?: { connectMode?: 'auto' | 'manual' }) {
    fakeSocket.connectMode = opts?.connectMode ?? 'auto';
    const conn = createRoomConnection({
      getSocket: () => fakeSocket as unknown as TypedSocket,
      refreshSession: refreshMock,
      getAccessToken: () => token,
      now: () => fixtureSnapshot.serverTime,
      onDispatch: (a) => dispatched.push(a),
      onEnded: (r) => ended.push(r),
      onToast: (m) => toasts.push(m),
      onSnapshotApplied: (s) => snapshotsApplied.push(s),
      getJoinParams: () => ({
        roomId: fixturePublicRoom.id,
        sessionId,
        lurk: false,
        mediaState: { ...mediaState },
        status: myStatus,
      }),
    });
    return conn;
  }

  async function goLive(conn: ReturnType<typeof setup>, snapshot: RoomSnapshot = fixtureSnapshot) {
    conn.start();
    fakeSocket.answerJoin(snapshot);
    await Promise.resolve();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    fakeSocket = createFakeSocket();
    token = 'initial-tok';
    mediaState = { isMicOn: true, isCameraOn: false };
    myStatus = 'coding';
    sessionId = 'session-1';
    refreshMock = vi.fn(async () => {
      token = 'refreshed-tok';
      return { accessToken: 'refreshed-tok' };
    });
    dispatched = [];
    ended = [];
    toasts = [];
    snapshotsApplied = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not emit room:join before connect and emits on connect', () => {
    const conn = setup({ connectMode: 'manual' });
    conn.start();

    expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
    expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(0);

    fakeSocket.connected = true;
    fakeSocket.trigger('connect');

    const joins = fakeSocket.emitted.filter((e) => e.event === 'room:join');
    expect(joins).toHaveLength(1);
    expect(joins[0].args[0]).toEqual({
      roomId: fixturePublicRoom.id,
      sessionId: 'session-1',
      lurk: false,
      mediaState: { isMicOn: true, isCameraOn: false },
      status: 'coding',
    });

    conn.stop();
  });

  it('does not attach a manager close listener on socket.io', () => {
    const conn = setup({ connectMode: 'manual' });
    conn.start();
    conn.stop();

    expect(fakeSocket.io.on).not.toHaveBeenCalledWith('close', expect.any(Function));
    expect(fakeSocket.io.off).not.toHaveBeenCalledWith('close', expect.any(Function));
  });

  it('reconnects in order: refresh -> connect with fresh token -> room:join with last sessionId, lurk, media, status', async () => {
    const order: string[] = [];
    refreshMock.mockImplementation(async () => {
      order.push('refresh');
      token = 'fresh-tok-2';
      return { accessToken: 'fresh-tok-2' };
    });
    const origConnect = fakeSocket.connect;
    fakeSocket.connect = vi.fn(() => {
      order.push(`connect:${String(fakeSocket.auth.token)}`);
      return origConnect();
    });

    const conn = setup();
    await goLive(conn);

    // Update status/media before drop
    mediaState = { isMicOn: false, isCameraOn: true };
    myStatus = 'stuck';
    fakeSocket.emitted.length = 0;
    order.length = 0;

    fakeSocket.connected = false;
    fakeSocket.trigger('disconnect', 'transport close');
    await vi.advanceTimersByTimeAsync(0);

    expect(order).toEqual(['refresh', 'connect:fresh-tok-2']);
    const joinEmit = fakeSocket.emitted.find((e) => e.event === 'room:join');
    expect(joinEmit?.args[0]).toEqual({
      roomId: fixturePublicRoom.id,
      sessionId: 'session-1',
      lurk: false,
      mediaState: { isMicOn: false, isCameraOn: true },
      status: 'stuck',
    });

    fakeSocket.answerJoin(fixtureSnapshot);
    expect(snapshotsApplied).toHaveLength(2);
    conn.stop();
  });

  it('sends participant:media if media changed between room:join and snapshot', async () => {
    const conn = setup();
    conn.start();
    mediaState = { isMicOn: false, isCameraOn: true };
    fakeSocket.answerJoin(fixtureSnapshot);
    await Promise.resolve();

    const mediaEmit = fakeSocket.emitted.find((e) => e.event === 'participant:media');
    expect(mediaEmit?.args[0]).toEqual({
      roomId: fixturePublicRoom.id,
      isMicOn: false,
      isCameraOn: true,
    });
    conn.stop();
  });

  it('retries after 1 s on failure, retries immediately on online, never overlaps attempts, and reuses token per outage', async () => {
    const conn = setup({ connectMode: 'manual' });
    conn.start();
    fakeSocket.connected = true;
    fakeSocket.trigger('connect');
    fakeSocket.answerJoin(fixtureSnapshot);

    // Drop
    fakeSocket.connected = false;
    fakeSocket.trigger('disconnect', 'transport close');
    await vi.advanceTimersByTimeAsync(0);

    // Attempt 1 refreshed once and started connect
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(fakeSocket.connect).toHaveBeenCalledTimes(2);

    // Online while attempt 1 is still in flight -> no overlapping attempt
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fakeSocket.connect).toHaveBeenCalledTimes(2);

    // Network error (active === true) -> schedules retry in 1 s
    fakeSocket.active = true;
    fakeSocket.trigger('connect_error', new Error('xhr poll error'));
    await vi.advanceTimersByTimeAsync(999);
    expect(fakeSocket.connect).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(fakeSocket.connect).toHaveBeenCalledTimes(3);
    // Token reused within same outage!
    expect(refreshMock).toHaveBeenCalledTimes(1);

    // Fail again, then trigger 'online' before 1 s -> immediate attempt
    fakeSocket.active = true;
    fakeSocket.trigger('connect_error', new Error('network'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fakeSocket.connect).toHaveBeenCalledTimes(4);
    expect(refreshMock).toHaveBeenCalledTimes(1);

    conn.stop();
  });

  describe('way back table', () => {
    it('refresh 401 ends stay with auth_lost and exact message, no further attempt', async () => {
      const conn = setup();
      await goLive(conn);
      refreshMock.mockRejectedValueOnce(makeError(401, 'Refresh session is no longer valid.', 'UNAUTHENTICATED'));

      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      await vi.advanceTimersByTimeAsync(0);

      expect(ended).toEqual([
        {
          kind: 'auth_lost',
          status: 401,
          message: 'Your session has ended. Please log in again.',
        },
      ]);

      await vi.advanceTimersByTimeAsync(5000);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });

    it('refresh 403 with unknown code ends stay with server message, no further attempt', async () => {
      const conn = setup();
      await goLive(conn);
      refreshMock.mockRejectedValueOnce(makeError(403, 'Account suspended until tomorrow.', 'SUSPENDED_FUTURE'));

      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      await vi.advanceTimersByTimeAsync(0);

      expect(ended).toEqual([
        {
          kind: 'auth_lost',
          status: 403,
          message: 'Account suspended until tomorrow.',
        },
      ]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });

    it('refresh 403 without a code ends stay with server message, no further attempt', async () => {
      const conn = setup();
      await goLive(conn);
      refreshMock.mockRejectedValueOnce(makeError(403, 'Access forbidden by policy.'));

      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      await vi.advanceTimersByTimeAsync(0);

      expect(ended).toEqual([
        {
          kind: 'auth_lost',
          status: 403,
          message: 'Access forbidden by policy.',
        },
      ]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });

    it('refresh 500 schedules next attempt after 1 s', async () => {
      const conn = setup();
      await goLive(conn);
      refreshMock.mockRejectedValueOnce(makeError(500, 'Server error', 'INTERNAL'));

      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      await vi.advanceTimersByTimeAsync(0);
      expect(ended).toHaveLength(0);
      expect(refreshMock).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1000);
      expect(refreshMock).toHaveBeenCalledTimes(2);
      conn.stop();
    });

    it('ack timeout on room:join schedules next attempt', async () => {
      const conn = setup();
      await goLive(conn);

      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      await vi.advanceTimersByTimeAsync(0);
      expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(2);

      // Wait 10 s for ack timeout + 1 s for next attempt
      await vi.advanceTimersByTimeAsync(10_000);
      expect(ended).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1000);
      expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(3);
      conn.stop();
    });

    it.each(['INTERNAL', 'RATE_LIMITED'] as const)(
      'ack %s on reconnect schedules next attempt',
      async (code) => {
        const conn = setup();
        await goLive(conn);

        fakeSocket.connected = false;
        fakeSocket.trigger('disconnect', 'transport close');
        await vi.advanceTimersByTimeAsync(0);
        fakeSocket.answerLastAck('room:join', { ok: false, code, message: 'Try again' });
        expect(ended).toHaveLength(0);

        await vi.advanceTimersByTimeAsync(1000);
        expect(fakeSocket.emitted.filter((e) => e.event === 'room:join')).toHaveLength(3);
        conn.stop();
      },
    );

    it('one io server disconnect triggers a fresh refresh and reconnects; a second before live ends to lobby', async () => {
      const conn = setup();
      await goLive(conn);

      // First io server disconnect -> new refresh first
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(1);
      expect(ended).toHaveLength(0);

      // Second io server disconnect before becoming live -> ends to lobby
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'io server disconnect');
      await vi.advanceTimersByTimeAsync(0);

      expect(ended).toEqual([
        {
          kind: 'lobby',
          cause: 'handshake_refused',
          message: 'We could not reconnect you. Join the room again.',
        },
      ]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(refreshMock).toHaveBeenCalledTimes(1);
    });

    it('handshake refused (connect_error with active === false) with fresh token ends to lobby', async () => {
      const conn = setup({ connectMode: 'manual' });
      conn.start();
      fakeSocket.connected = true;
      fakeSocket.trigger('connect');
      fakeSocket.answerJoin(fixtureSnapshot);

      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshMock).toHaveBeenCalledTimes(1);

      fakeSocket.active = false;
      fakeSocket.trigger('connect_error', new Error('anything'));

      expect(ended).toEqual([
        {
          kind: 'lobby',
          cause: 'handshake_refused',
          message: 'We could not reconnect you. Join the room again.',
        },
      ]);
      await vi.advanceTimersByTimeAsync(5000);
      expect(fakeSocket.connect).toHaveBeenCalledTimes(2);
    });

    it.each([
      ['kicked', 'kicked', 'You were removed from this room. You can join it again.'],
      ['banned', 'banned', 'You are banned from this room.'],
      ['left_group', 'kicked', 'You are no longer in the group this room belongs to.'],
    ] as const)('member:removed %s ends stay to lobby with exact message', async (reason, cause, expected) => {
      const conn = setup();
      await goLive(conn);

      fakeSocket.trigger('member:removed', {
        roomId: fixturePublicRoom.id,
        userId: 'user-1',
        reason,
      });

      expect(ended).toEqual([{ kind: 'lobby', cause, message: expected }]);
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });

    it('room:closed ends stay to lobby with the event message', async () => {
      const conn = setup();
      await goLive(conn);

      fakeSocket.trigger('room:closed', {
        roomId: fixturePublicRoom.id,
        closedByUserId: 'user-1',
        message: 'Host closed this room.',
      });

      expect(ended).toEqual([
        { kind: 'lobby', cause: 'closed', message: 'Host closed this room.' },
      ]);
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });

    it.each([
      ['BANNED', 'You are banned from this room.'],
      ['ROOM_CLOSED', 'This room was closed while you were away.'],
      ['ROOM_NOT_FOUND', 'This room no longer exists.'],
      ['NOT_A_MEMBER', 'You were removed from this room while you were away.'],
      ['INVITE_REQUIRED', 'You need an invite to join this room.'],
      ['ROOM_FULL', 'The room filled up while you were away.'],
    ] as const)('reconnect ack %s ends stay to lobby with exact message', async (code, expected) => {
      const conn = setup();
      await goLive(conn);

      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      await vi.advanceTimersByTimeAsync(0);

      fakeSocket.answerLastAck('room:join', { ok: false, code, message: 'Server raw msg' });

      expect(ended).toEqual([{ kind: 'lobby', cause: 'join_refused', message: expected }]);
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });

    it('first room:join refused ends stay with server message', () => {
      const conn = setup();
      conn.start();
      fakeSocket.answerLastAck('room:join', {
        ok: false,
        code: 'ROOM_FULL',
        message: 'This room is full.',
      });

      expect(ended).toEqual([
        {
          kind: 'lobby',
          cause: 'join_refused',
          message: 'This room is full right now.',
          beforeEntry: true,
        },
      ]);
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });
  });

  describe('leave during refresh, connect, and join + late acks', () => {
    it('leave during refresh stops attempt and ignores late resolution', async () => {
      let resolveRefresh!: (val: { accessToken: string }) => void;
      const conn = setup();
      await goLive(conn);

      refreshMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRefresh = resolve;
          }),
      );

      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      await vi.advanceTimersByTimeAsync(0);

      conn.stop();
      resolveRefresh({ accessToken: 'late-tok' });
      await vi.advanceTimersByTimeAsync(5000);

      expect(fakeSocket.connect).toHaveBeenCalledTimes(1);
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });

    it('leave during connect stops attempt and disconnects socket', async () => {
      const conn = setup({ connectMode: 'manual' });
      conn.start();
      conn.stop();

      expect(fakeSocket.disconnect).toHaveBeenCalledTimes(1);
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });

    it('leave during join ignores late room:join ack', () => {
      const conn = setup();
      conn.start();
      const pending = fakeSocket.pendingAcks[0];
      expect(pending?.event).toBe('room:join');

      conn.stop();
      // Late ack arrives after stop
      pending.ack({ ok: true, data: fixtureSnapshot });

      expect(snapshotsApplied).toHaveLength(0);
      expect(toasts).toHaveLength(0);
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });
  });

  describe('send commands: offline, ack error, timeout, drop, and late ack', () => {
    it('refuses to emit while not live and shows offline toast', async () => {
      const conn = setup({ connectMode: 'manual' });
      conn.start();

      const res = await conn.send('chat:send', {
        roomId: fixturePublicRoom.id,
        sessionId: 'session-1',
        body: 'hi',
      });
      expect(res.ok).toBe(false);
      expect(fakeSocket.emitted.filter((e) => e.event === 'chat:send')).toHaveLength(0);
      expect(toasts).toEqual(['You are offline. Try again when you are back in the room.']);
      conn.stop();
    });

    it('shows toast on ack error, ack timeout (10 s), and drop before ack, and ignores late ack', async () => {
      const conn = setup();
      await goLive(conn);

      // 1. Ack error
      const p1 = conn.send('room:phase:set', { roomId: fixturePublicRoom.id, phase: 'PROBLEM' });
      fakeSocket.answerLastAck('room:phase:set', {
        ok: false,
        code: 'NOT_CONTROLLER',
        message: 'Someone else controls the room right now.',
      } satisfies AckResult);
      expect((await p1).ok).toBe(false);
      expect(toasts).toContain('Someone else controls the room right now.');

      // 2. Ack timeout (10 s) + late ack ignored
      const p2 = conn.send('pomodoro:pause', { roomId: fixturePublicRoom.id });
      const latePending = fakeSocket.pendingAcks.find((p) => p.event === 'pomodoro:pause')!;
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await p2).ok).toBe(false);
      expect(toasts.length).toBe(2);

      // Late ack arrives after timeout -> changes nothing, shows nothing
      latePending.ack({ ok: false, code: 'INTERNAL', message: 'Late error' });
      expect(toasts.length).toBe(2);

      // 3. Drop before ack
      const p3 = conn.send('pomodoro:cancel', { roomId: fixturePublicRoom.id });
      fakeSocket.connected = false;
      fakeSocket.trigger('disconnect', 'transport close');
      expect((await p3).ok).toBe(false);
      expect(toasts.length).toBe(3);

      conn.stop();
      expect(fakeSocket.totalListenerCount()).toBe(0);
    });
  });
});
