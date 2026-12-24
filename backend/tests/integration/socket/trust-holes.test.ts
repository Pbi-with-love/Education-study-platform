import { expect, test, vi } from 'vitest';
import { setup, connect, waitFor } from '../../helpers/socket.ts';
import { createRoom, db, message } from '../../helpers/fixtures.ts';

test('removed and inactive memberships cannot join even invisibly', async () => {
  const { host, guest, ids, account } = await setup(false);
  const seen = vi.fn();
  host.onAny(seen);
  for (const sql of ["UPDATE room_members SET member_status='left'", 'DELETE FROM room_members']) {
    await db.query(sql + ' WHERE room_id=$1 AND user_id<>$2', [ids.roomId, account.user.id]);
    for (const lurk of [false, true]) {
      expect(await guest.timeout(2000).emitWithAck('room:join', { ...ids, lurk })).toMatchObject({
        code: 'NOT_A_MEMBER',
      });
      expect(await guest.timeout(2000).emitWithAck('room:leave', ids)).toMatchObject({
        code: 'NOT_IN_ROOM',
      });
    }
  }
  await db.query(
    "INSERT INTO room_members(room_id,user_id,member_status) SELECT $1,id,'banned' FROM users WHERE id<>$2 ORDER BY created_at DESC LIMIT 1",
    [ids.roomId, account.user.id],
  );
  expect(await guest.timeout(2000).emitWithAck('room:join', ids)).toMatchObject({ code: 'BANNED' });
  expect(seen).not.toHaveBeenCalled();
});

test('missing room refuses join, missing session opens a new one', async () => {
  const { guest, ids } = await setup(false);
  expect(
    await guest.timeout(2000).emitWithAck('room:join', { ...ids, roomId: crypto.randomUUID() }),
  ).toMatchObject({ code: 'ROOM_NOT_FOUND' });
  await db.query('UPDATE room_sessions SET ended_at=now() WHERE id=$1', [ids.sessionId]);
  expect(await guest.timeout(2000).emitWithAck('room:join', ids)).toMatchObject({ ok: true, data: { sessionId: expect.not.stringMatching(ids.sessionId) } });
});

test('problem locks chat for everyone but permits repeated reactions', async () => {
  const { host, guest, ids } = await setup();
  const payload = { ...ids, messageId: await message(ids.roomId, ids.sessionId), reaction: '🔥' };
  for (const phase of ['PROBLEM', 'DISCUSSION', 'PROBLEM']) {
    await host.timeout(2000).emitWithAck('room:phase:set', { ...ids, phase });
    for (const socket of [host, guest]) {
      expect(await socket.timeout(2000).emitWithAck('chat:send', { ...ids, body: 'hi' })).toMatchObject(
        phase === 'PROBLEM' ? { code: 'CHAT_LOCKED' } : { ok: true },
      );
      expect(await socket.timeout(2000).emitWithAck('reaction:send', payload)).toEqual({ ok: true });
    }
  }
  expect(
    (await db.query('SELECT * FROM message_reactions WHERE message_id=$1', [payload.messageId]))
      .rowCount,
  ).toBe(2);
  await db.query('DELETE FROM room_messages WHERE id=$1', [payload.messageId]);
});

test('cross-room and deleted messages reject both reaction operations without mutations', async () => {
  const { account, host, guest, ids } = await setup();
  const other = await createRoom(account);
  const received = vi.fn();
  guest.onAny(received);
  for (const messageId of [
    await message(other.id, other.activeSessionId),
    await message(ids.roomId, ids.sessionId),
  ]) {
    await db.query('UPDATE room_messages SET deleted_at=now() WHERE id=$1 AND room_id=$2', [
      messageId,
      ids.roomId,
    ]);
    await db.query(
      "INSERT INTO message_reactions(message_id,user_id,reaction_code) VALUES($1,$2,'🔥')",
      [messageId, account.user.id],
    );
    for (const [event, reaction] of [
      ['reaction:send', '👍'],
      ['reaction:remove', '🔥'],
    ]) {
      expect(await host.timeout(2000).emitWithAck(event, { ...ids, messageId, reaction })).toMatchObject(
        { code: 'MESSAGE_NOT_FOUND' },
      );
    }
    expect(
      (await db.query('SELECT reaction_code FROM message_reactions WHERE message_id=$1', [messageId]))
        .rows,
    ).toEqual([{ reaction_code: '🔥' }]);
    await db.query('DELETE FROM room_messages WHERE id=$1', [messageId]);
  }
  expect(received).not.toHaveBeenCalled();
});

test('signals reach only the requested peer, including a lurking peer', async () => {
  const { host, guest, account, ids } = await setup(false);
  await guest.timeout(2000).emitWithAck('room:join', { ...ids, lurk: true });
  const other = await createRoom(account);
  const remote = await connect(account.token),
    idle = await connect(account.token);
  await remote
    .timeout(2000)
    .emitWithAck('room:join', { roomId: other.id, sessionId: other.activeSessionId });
  for (const prefix of ['webrtc', 'screen-share']) {
    for (const action of ['offer', 'answer', 'ice-candidate']) {
      const [from, to] = action === 'answer' ? [host, guest] : [guest, host];
      const event = prefix + ':' + action;
      const data =
        action === 'ice-candidate'
          ? { candidate: { candidate: 'ice' } }
          : { description: { type: action } };
      const received = waitFor(to, event);
      from.emit(event, { ...ids, ...data, targetSocketId: to.id });
      expect(await received).toEqual({ roomId: ids.roomId, sourceSocketId: from.id, ...data });
      const leak = vi.fn();
      for (const s of [to, remote, idle]) s.on(event, leak);
      for (const targetSocketId of [remote.id, idle.id, ids.roomId]) {
        expect(
          await from.timeout(2000).emitWithAck(event, { ...ids, ...data, targetSocketId }),
        ).toMatchObject({ code: 'PEER_NOT_FOUND' });
      }
      expect(leak).not.toHaveBeenCalled();
    }
  }
});

test('join queues status immediately, malformed fire-and-forget events do not break it', async () => {
  const { host, guest, ids } = await setup(false);
  const seen = waitFor(host, 'participant:status');
  guest.emit('participant:status');
  guest.emit('participant:status', null);
  guest.emit('room:join', ids);
  guest.emit('participant:status', { ...ids, status: 'coding' });
  expect(await seen).toMatchObject({ status: 'coding', socketId: guest.id });
});

test('switches leave the old room and mode, same join keeps phase and timer', async () => {
  const { host, guest, account, ids } = await setup();
  await host.timeout(2000).emitWithAck('room:phase:set', { ...ids, phase: 'SOLUTION' });
  await host.timeout(2000).emitWithAck('pomodoro:start', ids);
  const joined = waitFor(host, 'room:joined');
  host.emit('room:join', ids);
  expect(await joined).toMatchObject({ phase: 'SOLUTION', pomodoroState: { status: 'running' } });
  const left = waitFor(guest, 'room:user-left');
  await host.timeout(2000).emitWithAck('room:join', { ...ids, lurk: true });
  expect(await left).toMatchObject({ socketId: host.id });
  expect(await host.timeout(2000).emitWithAck('pomodoro:cancel', ids)).toEqual({ ok: true });
  await host.timeout(2000).emitWithAck('room:join', ids);
  const other = await createRoom(account);
  const departed = waitFor(guest, 'room:user-left');
  await host
    .timeout(2000)
    .emitWithAck('room:join', { roomId: other.id, sessionId: other.activeSessionId });
  await departed;
  const leak = vi.fn();
  host.on('participant:status', leak);
  await guest.timeout(2000).emitWithAck('participant:status', { ...ids, status: 'coding' });
  expect(await host.timeout(2000).emitWithAck('room:leave', ids)).toMatchObject({ code: 'NOT_IN_ROOM' });
  expect(leak).not.toHaveBeenCalled();
});

test('join and chat use the open session even with forged ids', async () => {
  const { host, guest, ids } = await setup(false);
  const forged = { ...ids, sessionId: crypto.randomUUID() };
  const joined = waitFor(guest, 'room:joined');
  guest.emit('room:join', forged);
  expect(await joined).toMatchObject(ids);
  await host.timeout(2000).emitWithAck('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  expect(await guest.timeout(2000).emitWithAck('chat:send', { ...forged, body: 'hello' })).toEqual({
    ok: true, data: expect.objectContaining({ ...ids, body: 'hello', clientMessageId: null }),
  });
  expect(
    (await db.query('SELECT session_id FROM room_messages WHERE room_id=$1', [ids.roomId])).rows,
  ).toEqual([{ session_id: ids.sessionId }]);
});

test('chat window spans sockets and reconnects', async () => {
  const { host, account, ids } = await setup(false);
  await host.timeout(2000).emitWithAck('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  const send = (s: typeof host) => s.timeout(2000).emitWithAck('chat:send', { ...ids, body: 'hello' });
  for (let i = 0; i < 5; i++) expect(await send(host)).toEqual({
    ok: true, data: expect.objectContaining({ ...ids, body: 'hello', clientMessageId: null }),
  });
  const second = await connect(account.token);
  await second.timeout(2000).emitWithAck('room:join', ids);
  expect(await send(second)).toMatchObject({ code: 'RATE_LIMITED' });
  second.disconnect();
  host.disconnect();
  const fresh = await connect(account.token);
  await fresh.timeout(2000).emitWithAck('room:join', ids);
  await fresh.timeout(2000).emitWithAck('room:phase:set', { ...ids, phase: 'DISCUSSION' });
  expect(await send(fresh)).toMatchObject({ code: 'RATE_LIMITED' });
});

test('host cannot pause, resume or cancel an absent cycle', async () => {
  const { host, ids } = await setup(false);
  for (const action of ['pause', 'resume', 'cancel']) {
    expect(await host.timeout(2000).emitWithAck('pomodoro:' + action, ids)).toMatchObject({
      ok: false, code: 'INVALID_STATE',
    });
  }
});
