import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';
import { restart, runJob } from '../../helpers/boot.ts';

async function fixture(roomType = 'focus') {
  const account = await register();
  const room = await createRoom(account, undefined, { roomType });
  const ids = { roomId: room.id, sessionId: room.activeSessionId };
  const host = await connect(account.token);
  const send = (event: string, extra = {}) => host.timeout(5000).emitWithAck(event, { ...ids, ...extra });
  const joined = vi.fn(), changed = vi.fn();
  host.on('room:joined', joined).on('room:phase:changed', changed);
  const snapshot = (await send('room:join')).data;
  async function ask() {
    const update = waitFor<{ question: { id: string } }>(host, 'question:updated');
    expect(await send('question:ask', { body: 'why?', isAnonymous: false })).toEqual({ ok: true });
    return (await update).question.id;
  }
  return { ids, host, account, send, snapshot, joined, changed, ask };
}

test('SUMMARY in arbitrary order persists across restart and focus allows chat', async () => {
  const { ids, account, send, changed } = await fixture();
  for (const phase of ['SUMMARY', 'PROBLEM', 'SUMMARY'])
    expect(await send('room:phase:set', { phase })).toEqual({ ok: true });
  expect(changed).toHaveBeenLastCalledWith({ roomId: ids.roomId, phase: 'SUMMARY' });
  await restart();
  const tab = await connect(account.token);
  expect(await tab.timeout(5000).emitWithAck('room:join', ids)).toMatchObject({ data: { phase: 'SUMMARY' } });
  expect(await tab.timeout(5000).emitWithAck('pomodoro:start', ids)).toEqual({ ok: true });
  expect(await tab.timeout(5000).emitWithAck('chat:send', { ...ids, body: 'hi' })).toMatchObject({ ok: true });
});

for (const answer of [false, true])
  for (const finish of ['cancel', 'complete'])
    test(`PROBLEM ${answer ? 'answer' : 'plain'} before, running, paused and after ${finish}`, async () => {
      const { ids, send, ask } = await fixture();
      const questionId = answer ? await ask() : undefined;
      const chat = () => send('chat:send', { body: 'text', questionId });
      expect(await chat()).toMatchObject({ code: 'CHAT_LOCKED' });
      expect(await send('pomodoro:start', { cycleType: 'short_break' })).toEqual({ ok: true });
      expect(await chat()).toMatchObject({ ok: true });
      expect(await send('pomodoro:pause')).toEqual({ ok: true });
      expect(await chat()).toMatchObject({ ok: true });
      if (finish === 'cancel') expect(await send('pomodoro:cancel')).toEqual({ ok: true });
      else {
        expect(await send('pomodoro:resume')).toEqual({ ok: true });
        await db.query("UPDATE pomodoro_cycles SET ends_at=clock_timestamp() WHERE room_id=$1", [ids.roomId]);
        await runJob('timer');
      }
      expect(await chat()).toMatchObject({ code: 'CHAT_LOCKED' });
    });

test('chill has no phase, supports both chats and timer, ends with viewer left', async () => {
  const { ids, send, snapshot, joined, changed, ask } = await fixture('chill');
  expect(snapshot.phase).toBeNull();
  expect(joined).toHaveBeenCalledWith(expect.objectContaining({ phase: null }));
  expect(await send('room:phase:set', { phase: 'SUMMARY' })).toMatchObject({ code: 'INVALID_STATE' });
  expect(await send('pomodoro:start')).toEqual({ ok: true });
  expect(await send('chat:send', { body: 'hey' })).toMatchObject({ ok: true });
  expect(await send('chat:send', { body: 'yes', questionId: await ask() })).toMatchObject({ ok: true });
  const watcher = await connect((await register()).token);
  expect(await watcher.timeout(5000).emitWithAck('room:join', { ...ids, lurk: true }))
    .toMatchObject({ data: { phase: null, timer: { status: 'running' } } });
  watcher.on('room:phase:changed', changed);
  const ended = waitFor(watcher, 'session:ended');
  await send('room:leave');
  expect(await ended).toMatchObject(ids);
  expect(changed).not.toHaveBeenCalled();
});

test('chill message racing close is refused without saving', async () => {
  const { ids, send, account } = await fixture('chill');
  const lock = await db.connect();
  let sent: Promise<unknown>;
  try {
    await lock.query('BEGIN');
    await lock.query('LOCK TABLE room_messages IN ACCESS EXCLUSIVE MODE');
    sent = send('chat:send', { body: 'late', clientMessageId: crypto.randomUUID() });
    await vi.waitFor(async () => expect((await db.query(
      "SELECT 1 FROM pg_locks WHERE relation='room_messages'::regclass AND NOT granted",
    )).rowCount).toBeGreaterThan(0), { timeout: 3000 });
    await api.post('/api/rooms/' + ids.roomId + '/close').set(account.auth).expect(200);
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
  expect(await sent).toMatchObject({ code: 'CHAT_LOCKED' });
  expect((await db.query('SELECT id FROM room_messages WHERE room_id=$1', [ids.roomId])).rowCount).toBe(0);
});
