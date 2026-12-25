import { describe, expect, it, vi } from 'vitest';
import type { HttpError } from '../../src/lib/http';
import { createRoomConnection, type RoomEndReason } from '../../src/features/room/state/roomConnection';
import type { RoomAction } from '../../src/features/room/state/roomReducer';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixtureSnapshot } from '../helpers/fixtures';

function setup(options: { isQuiet?: () => boolean; refreshSession?: () => Promise<{ accessToken: string }> } = {}) {
  const socket = createFakeSocket();
  const actions: RoomAction[] = [];
  const ended: RoomEndReason[] = [];
  const toasts: string[] = [];
  const refreshSession =
    options.refreshSession ?? vi.fn(async () => ({ accessToken: 'refreshed-tok' }));

  const conn = createRoomConnection({
    getSocket: () => socket as unknown as ReturnType<Parameters<typeof createRoomConnection>[0]['getSocket']>,
    refreshSession,
    getAccessToken: () => 'tok-1',
    onDispatch: (a) => actions.push(a),
    onEnded: (r) => ended.push(r),
    onToast: (m) => toasts.push(m),
    getJoinParams: () => ({
      roomId: fixtureSnapshot.roomId,
      sessionId: fixtureSnapshot.sessionId ?? undefined,
      lurk: false,
      mediaState: { isMicOn: false, isCameraOn: false },
      status: 'reading',
    }),
    isQuiet: options.isQuiet,
  });

  conn.start();
  socket.connected = true;
  socket.trigger('connect');
  socket.answerJoin(fixtureSnapshot);
  actions.length = 0;

  return { socket, conn, actions, ended, toasts, refreshSession };
}

describe('roomConnection silent account-closing mode (spec 030)', () => {
  it('holds disconnect, room:closed, and member:removed while quiet and runs them in order on resume()', () => {
    let quiet = true;
    const { socket, conn, actions, ended, toasts } = setup({ isQuiet: () => quiet });

    socket.trigger('room:closed', {
      roomId: fixtureSnapshot.roomId,
      closedByUserId: 'user-1',
      message: 'Room closed',
    });
    socket.connected = false;
    socket.trigger('disconnect', 'io server disconnect');

    expect(actions).toEqual([]);
    expect(ended).toEqual([]);
    expect(toasts).toEqual([]);

    quiet = false;
    conn.resume();

    // room:closed ran first and ended the stay; held disconnect is a no-op because active is false
    expect(ended).toEqual([
      { kind: 'lobby', cause: 'closed', message: 'Room closed' },
    ]);
    expect(actions.some((a) => a.type === 'EVENT_ROOM_CLOSED')).toBe(true);
    expect(actions.some((a) => a.type === 'CONNECTION_DROPPED')).toBe(false);
  });

  it('holds member:removed while quiet and runs it on resume()', () => {
    let quiet = true;
    const { socket, conn, ended } = setup({ isQuiet: () => quiet });

    socket.trigger('member:removed', {
      roomId: fixtureSnapshot.roomId,
      reason: 'kicked',
    });
    expect(ended).toEqual([]);

    quiet = false;
    conn.resume();
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ kind: 'lobby', cause: 'kicked' });
  });

  it('holds an in-flight 401 refresh failure while quiet and delivers auth_lost on resume()', async () => {
    let quiet = false;
    let rejectRefresh!: (err: HttpError) => void;
    const refreshSession = vi.fn(
      () =>
        new Promise<{ accessToken: string }>((_, reject) => {
          rejectRefresh = reject;
        }),
    );

    const { socket, conn, ended } = setup({ isQuiet: () => quiet, refreshSession });

    socket.connected = false;
    socket.trigger('disconnect', 'transport close');
    // Now account deletion begins before refresh rejects
    quiet = true;
    const err: HttpError = new Error('Unauthorized');
    err.status = 401;
    rejectRefresh(err);
    await Promise.resolve();
    await Promise.resolve();

    expect(ended).toEqual([]);

    quiet = false;
    conn.resume();
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ kind: 'auth_lost', status: 401 });
  });

  it('forgets held events on stop()', () => {
    let quiet = true;
    const { socket, conn, ended, actions } = setup({ isQuiet: () => quiet });

    socket.trigger('room:closed', {
      roomId: fixtureSnapshot.roomId,
      closedByUserId: 'user-1',
      message: 'Room closed',
    });
    conn.stop();
    quiet = false;
    conn.resume();

    expect(ended).toEqual([]);
    expect(actions).toEqual([]);
  });

  it('behaves unchanged when isQuiet is not provided', () => {
    const { socket, ended } = setup();

    socket.trigger('room:closed', {
      roomId: fixtureSnapshot.roomId,
      closedByUserId: 'user-1',
      message: 'Closed normally',
    });
    expect(ended).toEqual([{ kind: 'lobby', cause: 'closed', message: 'Closed normally' }]);
  });
});
