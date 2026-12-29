import { clientEventSchemas } from '@nexus/contracts';
import { expect, test, vi } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';

type Tab = Awaited<ReturnType<typeof connect>>;
async function scene() {
  const room = await setup();
  const { host, ids } = room;
  const send = (tab: Tab, event: string, data = {}) => tab.timeout(5000).emitWithAck(event, { ...ids, ...data });
  await send(host, 'room:phase:set', { phase: 'DISCUSSION' });
  const viewer = await connect((await register()).token);
  expect((await send(viewer, 'room:join', { lurk: true })).ok).toBe(true);
  async function make(tab: Tab, type: string) {
    if (type === 'message') return { messageId: (await send(tab, 'chat:send', { body: 'text' })).data.id };
    const update = waitFor<{ question: { id: string } }>(tab, 'question:updated');
    expect(await send(tab, 'question:ask', { body: 'why', isAnonymous: true })).toEqual({ ok: true });
    return { questionId: (await update).question.id };
  }
  return { ...room, send, viewer, make };
}

test.each(['message', 'question'])('%s roles, receivers, second ack and foreign target', async type => {
  const { account, host, guest, viewer, send, ids, make } = await scene();
  const { roomId } = ids, event = type + ':delete';
  const outsider = await connect(account.token);
  const target = await make(host, type);
  for (const [tab, code] of [[outsider, 'NOT_IN_ROOM'], [viewer, 'READ_ONLY'], [guest, 'NOT_YOUR_' + type.toUpperCase()]] as const)
    expect(await send(tab, event, target)).toMatchObject({ ok: false, code });
  const foreignOwner = await register(), foreign = await createRoom(foreignOwner);
  const foreignHost = await connect(foreignOwner.token);
  expect(await send(foreignHost, 'room:join', { roomId: foreign.id, sessionId: foreign.activeSessionId }))
    .toMatchObject({ ok: true });
  expect(await send(foreignHost, event, { roomId: foreign.id, ...target })).toMatchObject({ code: type.toUpperCase() + '_NOT_FOUND' });
  const tabs = [host, guest, viewer];
  const logs = tabs.map(tab => {
    const log: unknown[] = [];
    tab.on(event + 'd', data => log.push(data));
    return log;
  });
  const remove = async (tab: Tab, item: object) => {
    for (const log of logs) log.length = 0;
    expect(await send(tab, event, item)).toEqual({ ok: true });
    expect(await send(tab, event, item)).toEqual({ ok: true });
    const barrier = tabs.map(t => waitFor(t, 'room:phase:changed'));
    await send(host, 'room:phase:set', { phase: 'DISCUSSION' });
    await Promise.all(barrier);
    for (const log of logs) expect(log).toEqual([{ roomId, ...item }]);
  };
  await remove(guest, await make(guest, type));
  await remove(host, await make(guest, type));
  await db.query("UPDATE room_members SET role='moderator' WHERE room_id=$1 AND role='member'", [roomId]);
  await remove(guest, target);
});

test.each(['message', 'question'])('%s stand-in can only delete their own', async type => {
  const { host, guest, send, ids, make, account } = await scene();
  const earlier = type === 'question' ? waitFor(guest, 'question:updated') : undefined;
  const theirs = await make(host, type);
  if (earlier) expect(await earlier).toMatchObject({ question: { id: theirs.questionId } });
  const mine = await make(guest, type);
  const change = waitFor(guest, 'room:controller');
  host.disconnect();
  await change;
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '121 seconds',
    last_seen_at=last_seen_at-interval '121 seconds' WHERE session_id=$1 AND user_id=$2`, [ids.sessionId, account.user.id]);
  expect(await send(guest, 'room:phase:set', { phase: 'SOLUTION' })).toEqual({ ok: true });
  expect(await send(guest, type + ':delete', theirs)).toMatchObject({ code: 'NOT_YOUR_' + type.toUpperCase() });
  expect(await send(guest, type + ':delete', mine)).toEqual({ ok: true });
});

test('accepted and ordinary answers disappear from every read and retry', async () => {
  const { host, guest, send, make, account, ids, viewer } = await scene();
  // The viewer receives the question, both answers, then acceptance before either deletion.
  const accepted = waitFor(viewer, 'question:updated', 4);
  const { questionId } = await make(host, 'question');
  const body = crypto.randomUUID(), clientMessageId = crypto.randomUUID();
  const answer = { body, questionId, clientMessageId };
  const messageId = (await send(guest, 'chat:send', answer)).data.id;
  const other = (await send(guest, 'chat:send', { body: 'second', questionId })).data.id;
  await send(host, 'reaction:send', { messageId, reaction: '🔥' });
  expect(await send(host, 'question:accept', { messageId, questionId })).toEqual({ ok: true });
  expect(await accepted).toMatchObject({ question: { id: questionId, answerCount: 2, acceptedAnswer: { messageId } } });
  expect(clientEventSchemas).toHaveProperty('message:delete');
  const log: string[] = [];
  host.onAny(event => log.push(event));
  for (const [id, count] of [[other, 1], [messageId, 0]] as const) {
    const update = waitFor(viewer, 'question:updated');
    log.length = 0;
    expect(await send(host, 'message:delete', { messageId: id })).toEqual({ ok: true });
    expect(log).toEqual(['message:deleted', 'question:updated']);
    expect(await update).toMatchObject({ question: { answerCount: count, acceptedAnswer: count ? { messageId } : null } });
  }
  expect(await send(guest, 'chat:send', answer)).toMatchObject({ code: 'MESSAGE_NOT_FOUND' });
  const path = '/api/rooms/' + ids.roomId;
  const snapshot = (await send(host, 'room:join')).data;
  expect(snapshot.questions).toMatchObject([{ acceptedAnswer: null, answerCount: 0 }]);
  for (const result of [snapshot, (await api.post(path + '/join').set(account.auth).expect(200)).body,
    (await api.get(path + '/messages').set(account.auth).expect(200)).body,
    (await api.get('/api/rooms/knowledge-feed').set(account.auth).expect(200)).body])
    expect(JSON.stringify(result)).not.toContain(body);
});

test('message and question deletes overtake a blocked snapshot', async () => {
  const { host, viewer, send, make, ids } = await scene();
  const message = await make(host, 'message'), question = await make(host, 'question');
  expect(clientEventSchemas).toHaveProperty('message:delete');
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('LOCK TABLE pomodoro_cycles IN ACCESS EXCLUSIVE MODE');
    const joining = viewer.timeout(10000).emitWithAck('room:join', { ...ids, lurk: true });
    await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_locks WHERE NOT granted
      AND relation='pomodoro_cycles'::regclass AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`)).rowCount)
      .toBeGreaterThan(0));
    for (const [event, item] of [['message', message], ['question', question]] as const) {
      const delivered = waitFor(viewer, event + ':deleted');
      expect(await send(host, event + ':delete', item)).toEqual({ ok: true });
      await delivered;
    }
    await lock.query('COMMIT');
    expect((await joining).data).toMatchObject({ questions: [], messages: [] });
  } finally {
    lock.release(true);
  }
});

test('only final read replays deletes and a question delete supersedes its update', async () => {
  const { host, guest, viewer, send, make, ids } = await scene();
  const items = [];
  for (let i = 0; i < 3; i++) items.push({ message: await make(host, 'message'), question: await make(host, 'question') });
  expect(clientEventSchemas).toHaveProperty('message:delete');
  const gates = await Promise.all([db.connect(), db.connect(), db.connect()]);
  const block = async (index: number) => {
    await gates[index].query('BEGIN');
    await gates[index].query('LOCK TABLE pomodoro_cycles IN ACCESS EXCLUSIVE MODE');
  };
  const waiting = (mode: string) => vi.waitFor(async () => {
    const { rowCount } = await db.query(`SELECT 1 FROM pg_locks WHERE NOT granted AND mode=$1
      AND relation='pomodoro_cycles'::regclass AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`, [mode]);
    expect(rowCount).toBe(1);
  }, { timeout: 3000 });
  const replay: unknown[] = [];
  viewer.on('room:snapshot', () => { replay.length = 0; });
  for (const event of ['question:updated', 'question:deleted', 'message:deleted'])
    viewer.on(event, data => replay.push([event, data]));
  try {
    await block(0);
    const joining = viewer.timeout(15000).emitWithAck('room:join', { ...ids, lurk: true });
    for (const [i, { message, question }] of items.entries()) {
      await waiting('AccessShareLock');
      const next = i < 2 ? block(i + 1) : undefined;
      if (next) await waiting('AccessExclusiveLock');
      expect(await send(host, 'message:delete', message)).toEqual({ ok: true });
      expect(await send(guest, 'question:vote', { ...question, vote: true })).toEqual({ ok: true });
      const delivered = waitFor(viewer, 'question:deleted');
      expect(await send(host, 'question:delete', question)).toEqual({ ok: true });
      await delivered;
      await gates[i].query('COMMIT');
      await next;
    }
    expect((await joining).ok).toBe(true);
    expect(replay).toEqual([['message:deleted', { roomId: ids.roomId, ...items[2].message }],
      ['question:deleted', { roomId: ids.roomId, ...items[2].question }]]);
  } finally {
    for (const gate of gates) gate.release(true);
  }
});
