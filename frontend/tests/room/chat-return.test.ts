import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomMessagesResponse, RoomSnapshot } from '@nexus/contracts';
import type { TypedSocket } from '../../src/lib/socket';
import { createRoomConnection } from '../../src/features/room/state/roomConnection';
import {
  initialRoomState,
  roomReducer,
  type RoomMessage,
  type RoomState,
} from '../../src/features/room/state/roomReducer';
import { createFakeSocket } from '../helpers/fake-socket';
import { fixturePublicRoom, fixtureSnapshot, fixtureUser } from '../helpers/fixtures';

const ROOM_ID = fixturePublicRoom.id;
const SESSION_ID = 'session-1';
const ME = fixtureUser.id;
const T0 = Date.parse('2026-12-20T10:00:00.000Z');

function makeMsg(id: string, tsOffsetMs: number): RoomMessage {
  return {
    id,
    questionId: null,
    body: `Msg ${id}`,
    messageType: 'text',
    createdAt: new Date(T0 + tsOffsetMs).toISOString(),
    senderUserId: ME,
    senderName: fixtureUser.displayName,
    senderAvatarUrl: null,
    reactions: [],
  };
}

describe('Spec 027b: chat return (repeat + page walk)', () => {
  let socket: ReturnType<typeof createFakeSocket>;
  let state: RoomState;
  let getMessagesPage: ReturnType<typeof vi.fn<(roomId: string, before: string, signal: AbortSignal) => Promise<RoomMessagesResponse>>>;

  beforeEach(() => {
    vi.useFakeTimers();
    socket = createFakeSocket();
    state = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: SESSION_ID,
      myUserId: ME,
      isLurking: false,
    });
    getMessagesPage = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function startConn(initialSnap: RoomSnapshot = fixtureSnapshot) {
    const conn = createRoomConnection({
      getSocket: () => socket as unknown as TypedSocket,
      refreshSession: vi.fn().mockResolvedValue({ accessToken: 'tok-fresh' }),
      getAccessToken: () => 'tok-1',
      windowTarget: null,
      onDispatch: (action) => {
        state = roomReducer(state, action);
      },
      onEnded: vi.fn(),
      onToast: vi.fn(),
      getJoinParams: () => ({
        roomId: ROOM_ID,
        sessionId: state.sessionId ?? SESSION_ID,
        lurk: false,
        mediaState: { isMicOn: false, isCameraOn: false },
        status: 'reading',
      }),
      getOutbox: () => state.outbox,
      getHeldMessages: () => state.messages,
      getMessagesPage,
    });
    conn.start();
    socket.answerJoin(initialSnap);
    return conn;
  }

  async function dropAndReturn(snap: RoomSnapshot = fixtureSnapshot) {
    socket.connected = false;
    socket.trigger('disconnect', 'transport close');
    await vi.advanceTimersByTimeAsync(0);
    socket.answerJoin(snap);
    await vi.advanceTimersByTimeAsync(0);
  }

  it('repeats sending entries oldest first, one at a time, once per return, never repeating failed entries', async () => {
    const conn = startConn();
    const cid1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const cid2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
    const cidFailed = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';

    state = roomReducer(state, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid1, body: 'first' });
    state = roomReducer(state, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid2, body: 'second', questionId: 'q-1' });
    state = roomReducer(state, { type: 'OUTBOX_ENQUEUE', clientMessageId: cidFailed, body: 'already failed' });
    state = roomReducer(state, { type: 'OUTBOX_ACK_FAIL', clientMessageId: cidFailed, reason: 'Old error' });

    await dropAndReturn();

    // Only the first sending entry is emitted so far
    let sends = socket.emitted.filter((e) => e.event === 'chat:send');
    expect(sends).toHaveLength(1);
    expect(sends[0].args[0]).toMatchObject({ body: 'first', clientMessageId: cid1 });

    // Answer first -> now second emits
    socket.answerLastAck('chat:send', {
      ok: true,
      data: { ...makeMsg('srv-1', 1000), body: 'first', roomId: ROOM_ID, sessionId: SESSION_ID, clientMessageId: cid1 },
    });
    await vi.advanceTimersByTimeAsync(0);

    sends = socket.emitted.filter((e) => e.event === 'chat:send');
    expect(sends).toHaveLength(2);
    expect(sends[1].args[0]).toMatchObject({ body: 'second', questionId: 'q-1', clientMessageId: cid2 });

    // Answer second -> failed entry is NEVER sent
    socket.answerLastAck('chat:send', {
      ok: true,
      data: { ...makeMsg('srv-2', 2000), body: 'second', questionId: 'q-1', roomId: ROOM_ID, sessionId: SESSION_ID, clientMessageId: cid2 },
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(socket.emitted.filter((e) => e.event === 'chat:send')).toHaveLength(2);
    expect(state.outbox).toHaveLength(1);
    expect(state.outbox[0].clientMessageId).toBe(cidFailed);
    conn.stop();
  });

  it('second drop during repeat aborts first loop and next return repeats remaining sending entries', async () => {
    const conn = startConn();
    const cid1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
    const cid2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';

    state = roomReducer(state, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid1, body: 'one' });
    state = roomReducer(state, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid2, body: 'two' });

    await dropAndReturn();
    expect(socket.emitted.filter((e) => e.event === 'chat:send')).toHaveLength(1);

    // Drop again before cid1 acks
    await dropAndReturn();

    // cid1 is emitted again on the new return
    const sends = socket.emitted.filter((e) => e.event === 'chat:send');
    expect(sends).toHaveLength(2);
    expect(sends[1].args[0]).toMatchObject({ clientMessageId: cid1 });

    // Settle cid1 then cid2
    socket.answerLastAck('chat:send', {
      ok: true,
      data: { ...makeMsg('srv-1', 1000), body: 'one', roomId: ROOM_ID, sessionId: SESSION_ID, clientMessageId: cid1 },
    });
    await vi.advanceTimersByTimeAsync(0);
    socket.answerLastAck('chat:send', {
      ok: true,
      data: { ...makeMsg('srv-2', 2000), body: 'two', roomId: ROOM_ID, sessionId: SESSION_ID, clientMessageId: cid2 },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(state.outbox).toEqual([]);
    conn.stop();
  });

  it.each([
    {
      code: 'CHAT_LOCKED' as const,
      serverMessage: 'Chat is locked.',
      expectedReason:
        'Chat is closed in the Problem phase. It opens in the next phase or in a break.',
    },
    {
      code: 'RATE_LIMITED' as const,
      serverMessage: 'Too many messages.',
      expectedReason: 'Too many tries. Wait a moment and try again.',
    },
    {
      code: 'MESSAGE_NOT_FOUND' as const,
      serverMessage: 'Message not found.',
      expectedReason: 'This message has been deleted.',
    },
  ])('handles repeat refusal $code', async ({ code, serverMessage, expectedReason }) => {
    const conn = startConn();
    const cid = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
    state = roomReducer(state, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid, body: 'msg' });

    await dropAndReturn();
    socket.answerLastAck('chat:send', { ok: false, code, message: serverMessage });
    await vi.advanceTimersByTimeAsync(0);

    expect(state.outbox[0]).toMatchObject({
      clientMessageId: cid,
      state: 'failed',
      reason: expectedReason,
      code,
    });
    conn.stop();
  });

  it('page walk stops at each of its four ends: oldest held, start, failure, 5 pages', async () => {
    const held = Array.from({ length: 5 }, (_, i) => makeMsg(`held-${i + 1}`, i * 1000));
    const snap50 = Array.from({ length: 50 }, (_, i) => makeMsg(`snap-${i + 1}`, 100_000 + i * 1000));

    // End 1: reaches oldest held
    const conn1 = startConn({ ...fixtureSnapshot, messages: held });
    getMessagesPage.mockResolvedValueOnce({
      ok: true,
      messages: [held[0], makeMsg('mid-1', 50_000)],
      hasMore: true,
    });
    await dropAndReturn({ ...fixtureSnapshot, messages: snap50 });
    expect(getMessagesPage).toHaveBeenCalledTimes(1);
    expect(state.messages[0].id).toBe('held-1');
    conn1.stop();

    // End 2: reaches start (hasMore: false)
    getMessagesPage.mockReset();
    socket.reset();
    state = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: SESSION_ID,
      myUserId: ME,
      isLurking: false,
    });
    const conn2 = startConn({ ...fixtureSnapshot, messages: held });
    getMessagesPage.mockResolvedValueOnce({
      ok: true,
      messages: [makeMsg('after-held', 50_000)],
      hasMore: false,
    });
    await dropAndReturn({ ...fixtureSnapshot, messages: snap50 });
    expect(getMessagesPage).toHaveBeenCalledTimes(1);
    expect(state.hasOlder).toBe(false);
    conn2.stop();

    // End 3: failure on page 2
    getMessagesPage.mockReset();
    socket.reset();
    state = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: SESSION_ID,
      myUserId: ME,
      isLurking: false,
    });
    const conn3 = startConn({ ...fixtureSnapshot, messages: held });
    getMessagesPage
      .mockResolvedValueOnce({ ok: true, messages: [makeMsg('p1-1', 80_000)], hasMore: true })
      .mockRejectedValueOnce(new Error('network error'));
    await dropAndReturn({ ...fixtureSnapshot, messages: snap50 });
    expect(getMessagesPage).toHaveBeenCalledTimes(2);
    expect(state.older.status).toBe('failed');
    expect(state.messages[0].id).toBe('p1-1');
    conn3.stop();

    // End 4: 5 pages cap
    getMessagesPage.mockReset();
    socket.reset();
    state = roomReducer(initialRoomState, {
      type: 'STAY_START',
      room: fixturePublicRoom,
      sessionId: SESSION_ID,
      myUserId: ME,
      isLurking: false,
    });
    const conn4 = startConn({ ...fixtureSnapshot, messages: held });
    for (let p = 1; p <= 6; p++) {
      getMessagesPage.mockResolvedValueOnce({
        ok: true,
        messages: [makeMsg(`p${p}-1`, 90_000 - p * 1000)],
        hasMore: true,
      });
    }
    await dropAndReturn({ ...fixtureSnapshot, messages: snap50 });
    expect(getMessagesPage).toHaveBeenCalledTimes(5);
    expect(state.messages[0].id).toBe('p5-1');
    expect(state.hasOlder).toBe(true);
    conn4.stop();
  });

  it('is loading older messages while the page walk runs, so no second request starts', async () => {
    const held = [makeMsg('held-1', 0)];
    const snap50 = Array.from({ length: 50 }, (_, i) => makeMsg(`snap-${i + 1}`, 100_000 + i * 1000));
    const conn = startConn({ ...fixtureSnapshot, messages: held });
    getMessagesPage.mockReturnValueOnce(new Promise<RoomMessagesResponse>(() => {}));
    await dropAndReturn({ ...fixtureSnapshot, messages: snap50 });
    expect(state.older).toEqual({ status: 'loading', before: null });
    conn.stop();
  });

  it('leaving during the page walk aborts and ignores late page resolution', async () => {
    const held = [makeMsg('held-1', 0)];
    const snap50 = Array.from({ length: 50 }, (_, i) => makeMsg(`snap-${i + 1}`, 100_000 + i * 1000));
    let resolvePage!: (value: RoomMessagesResponse) => void;
    let capturedSignal: AbortSignal | undefined;
    getMessagesPage.mockImplementationOnce((_roomId, _before, signal) => {
      capturedSignal = signal;
      return new Promise<RoomMessagesResponse>((resolve) => {
        resolvePage = resolve;
      });
    });

    const conn = startConn({ ...fixtureSnapshot, messages: held });
    await dropAndReturn({ ...fixtureSnapshot, messages: snap50 });
    expect(getMessagesPage).toHaveBeenCalledTimes(1);

    conn.stop();
    expect(capturedSignal?.aborted).toBe(true);

    const beforeResolve = state;
    resolvePage({ ok: true, messages: [makeMsg('late-1', 50_000)], hasMore: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(state).toBe(beforeResolve);
  });

  it('gives up on a page of the walk after 10 s', async () => {
    const held = [makeMsg('held-1', 0)];
    const snap50 = Array.from({ length: 50 }, (_, i) => makeMsg(`snap-${i + 1}`, 100_000 + i * 1000));
    getMessagesPage.mockImplementation(
      (_roomId, _before, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const conn = startConn({ ...fixtureSnapshot, messages: held });

    await dropAndReturn({ ...fixtureSnapshot, messages: snap50 });
    await vi.advanceTimersByTimeAsync(9_999);
    expect(state.older.status).toBe('loading');
    await vi.advanceTimersByTimeAsync(1);
    expect(state.older.status).toBe('failed');
    expect(getMessagesPage).toHaveBeenCalledTimes(1);
    conn.stop();
  });

  it('a chat:new queued during a reconnect settles the failed entry it belongs to', async () => {
    const conn = startConn();
    const cid = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
    state = roomReducer(state, { type: 'OUTBOX_ENQUEUE', clientMessageId: cid, body: 'late' });
    state = roomReducer(state, { type: 'OUTBOX_ACK_FAIL', clientMessageId: cid, reason: 'Timed out' });

    socket.connected = false;
    socket.trigger('disconnect', 'transport close');
    await vi.advanceTimersByTimeAsync(0);
    socket.trigger('chat:new', {
      ...makeMsg('srv-late', 3000),
      body: 'late',
      senderUserId: ME,
      roomId: ROOM_ID,
      sessionId: SESSION_ID,
      clientMessageId: cid,
    });
    expect(state.outbox).toHaveLength(1);

    socket.answerJoin(fixtureSnapshot);
    await vi.advanceTimersByTimeAsync(0);

    expect(state.outbox).toEqual([]);
    expect(state.messages.filter((m) => m.id === 'srv-late')).toHaveLength(1);
    expect(socket.emitted.filter((e) => e.event === 'chat:send')).toHaveLength(0);
    conn.stop();
  });
});
