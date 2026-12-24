import { expect, test, vi } from 'vitest';
import { restart, runJob } from '../../helpers/boot.ts';
import { createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';

test.each(['running','paused','due','drop'])('recovery after %s', async mode => {
  const owner = await register();
  const { id: roomId, activeSessionId: sessionId } = await createRoom(owner);
  let host = await connect(owner.token);
  const ask = (event: string) => host.timeout(5000).emitWithAck(event, { roomId, sessionId, phase: "SOLUTION" });
  await ask('room:join');
  await ask('room:phase:set');
  await ask('pomodoro:start');
  if (mode === 'paused') await ask('pomodoro:pause');
  const { data } = await ask('room:join');
  expect(data).toMatchObject({ phase: 'SOLUTION', controllerUserId: owner.user.id,
    timer: { status: mode === 'paused' ? 'paused' : 'running' } });
  if (mode === 'drop') {
    const seen = async () => (await db.query('SELECT last_seen_at::text FROM session_participants WHERE session_id=$1', [sessionId])).rows[0].last_seen_at;
    const before = await seen();
    host.io.engine.close();
    await vi.waitFor(async () => expect(await seen()).not.toBe(before));
    await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '200 ms',
      last_seen_at=last_seen_at-interval '200 ms' WHERE session_id=$1`, [sessionId]);
  } else {
    if (mode === 'due')
      await db.query('UPDATE pomodoro_cycles SET ends_at=started_at WHERE room_id=$1', [roomId]);
    await restart();
    await runJob('timer');
  }
  host = await connect(owner.token);
  const snapshot = (await ask('room:join')).data;
  expect(snapshot).toMatchObject({ sessionId, phase: 'SOLUTION', controllerUserId: owner.user.id,
    timer: mode === 'due' ? null : data.timer });
  if (mode === 'due')
    expect((await db.query(`SELECT sync_status,ended_at=ends_at AS exact FROM pomodoro_cycles
      WHERE room_id=$1`, [roomId])).rows).toEqual([{ sync_status: 'completed', exact: true }]);
  await db.query("UPDATE room_sessions SET phase='PROBLEM' WHERE id=$1", [sessionId]);
  expect(await host.timeout(5000).emitWithAck('chat:send', { roomId, sessionId, body: 'locked' })).toMatchObject({ code: 'CHAT_LOCKED' });
});
