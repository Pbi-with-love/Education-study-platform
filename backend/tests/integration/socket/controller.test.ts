import { expect, test } from 'vitest';
import type { Socket } from 'socket.io-client';
import { runJob } from '../../helpers/boot.ts';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

test('control follows host grace, moderator role, longest visible stay and host return', async () => {
  const owner = await register();
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  const path = '/api/rooms/' + roomId;
  const ask = (s: Socket, event: string, lurk = false) =>
    s.timeout(5000).emitWithAck(event, { roomId, sessionId, phase: "SOLUTION", lurk });
  const host = await connect(owner.token);
  const add = async () => {
    const account = await register();
    await api.post(path + '/join').set(account.auth).expect(200);
    const socket = await connect(account.token);
    await ask(socket, 'room:join');
    return { socket, id: account.user.id };
  };
  const changed = async (socket: Socket, controllerUserId: string, work: () => unknown) => {
    const event = waitFor(socket, 'room:controller');
    await work();
    expect(await event).toEqual({ roomId, controllerUserId });
  };
  await changed(host, owner.user.id, () => ask(host, 'room:join'));
  const first = await add(), mod = await add();
  const role = (role: string) => api.patch(path + '/members/' + mod.id).set(owner.auth).send({ role }).expect(200);
  await changed(first.socket, owner.user.id, () => role('moderator'));
  await changed(first.socket, owner.user.id, () => host.disconnect());
  const denied = { ok: false, code: 'NOT_CONTROLLER', message: 'Someone else controls the room right now.' };
  for (const event of ['pomodoro:start', 'room:phase:set']) expect(await ask(mod.socket, event)).toEqual(denied);
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '121 seconds',
    last_seen_at=last_seen_at-interval '121 seconds' WHERE session_id=$1 AND user_id=$2`, [sessionId, owner.user.id]);
  expect(await ask(mod.socket, 'pomodoro:start')).toEqual({ ok: true });
  expect(await ask(mod.socket, 'room:phase:set')).toEqual({ ok: true });
  const error = waitFor(mod.socket, 'room:close:error');
  expect(await ask(mod.socket, 'room:close')).toMatchObject({ code: 'NOT_HOST' });
  await error;
  await changed(first.socket, mod.id, () => runJob('attendance'));
  await changed(first.socket, first.id, () => role('member'));
  expect(await ask(first.socket, 'pomodoro:pause')).toEqual({ ok: true });
  expect(await ask(first.socket, 'room:phase:set')).toEqual({ ok: true });
  await changed(first.socket, first.id, () => ask(mod.socket, 'room:leave'));
  const back = await connect(owner.token);
  await changed(first.socket, owner.user.id, () => ask(back, 'room:join', true));
  expect(await ask(first.socket, 'pomodoro:resume')).toEqual(denied);
  expect(await ask(back, 'pomodoro:resume')).toEqual({ ok: true });
});
