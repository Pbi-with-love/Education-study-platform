import { expect, test } from 'vitest';
import { api, db } from '../../helpers/fixtures.ts';
import { setup, waitFor } from '../../helpers/socket.ts';

async function scene() {
  const room = await setup();
  const { host, guest, ids } = room;
  const send = (tab: typeof host, event: string, data = {}) => tab.timeout(5000).emitWithAck(event, { ...ids, ...data });
  await send(host, 'room:phase:set', { phase: 'DISCUSSION' });
  async function ask() {
    const changed = waitFor<{ question: { id: string } }>(host, 'question:updated');
    expect(await send(guest, 'question:ask', { body: 'private', isAnonymous: true })).toEqual({ ok: true });
    return { questionId: (await changed).question.id };
  }
  return { ...room, send, ask };
}

test('delete clears votes, acceptance, mine and summary, preserves chat and rejects later actions', async () => {
  const { host, guest, ids, account, send, ask } = await scene();
  const q = await ask();
  const answer = { ...q, body: 'answer' };
  const messageId = (await send(host, 'chat:send', answer)).data.id;
  const vote = { ...q, vote: true }, accept = { ...q, messageId };
  expect(await send(host, 'question:vote', vote)).toEqual({ ok: true });
  expect(await send(guest, 'question:accept', accept)).toEqual({ ok: true });
  expect(await send(guest, 'question:delete', q)).toEqual({ ok: true });
  expect((await db.query(`SELECT body,deleted_at,accepted_message_id,
    (SELECT count(*)::int FROM question_votes WHERE question_id=$1) AS votes FROM questions WHERE id=$1`,
    [q.questionId])).rows[0]).toEqual({ body: 'private', deleted_at: expect.any(Date), accepted_message_id: null, votes: 0 });
  for (const tab of [guest, host]) expect((await send(tab, 'room:join')).data).toMatchObject({
    questions: [], myQuestions: { askedIds: [], votedIds: [] }, messages: [{ id: messageId, body: 'answer', questionId: null }],
  });
  const result = await api.get('/api/sessions/' + ids.sessionId + '/summary').set(account.auth).expect(200);
  expect(result.body.summary.questions).toEqual({ total: 0, answered: 0 });
  for (const [event, data] of [['question:vote', vote], ['question:accept', accept], ['chat:send', answer]] as const)
    expect(await send(host, event, data)).toMatchObject({ code: 'QUESTION_NOT_FOUND' });
});

test('anonymous deletion sends identical plain acks and only public ids for asker and host', async () => {
  const { host, guest, ids, send, ask } = await scene();
  for (const actor of [guest, host]) {
    const q = await ask();
    const logs = [host, guest].map(tab => {
      const events: unknown[] = [];
      tab.onAny((event, payload) => events.push([event, payload]));
      return events;
    });
    expect(await send(actor, 'question:delete', q)).toEqual({ ok: true });
    const barrier = waitFor(guest, 'room:phase:changed');
    await send(host, 'room:phase:set', { phase: 'DISCUSSION' });
    await barrier;
    for (const log of logs) expect(log.slice(0, -1)).toEqual([['question:deleted', { roomId: ids.roomId, ...q }]]);
  }
});

test('vote and answer racing deletion cannot survive as links', async () => {
  const { host, guest, ids, send, ask, account } = await scene();
  const q = await ask();
  const { connect } = await import('../../helpers/socket.ts');
  const tab = await connect(account.token);
  await send(tab, 'room:join');
  const [del, vote, answer] = await Promise.all([send(guest, 'question:delete', q),
    send(host, 'question:vote', { ...q, vote: true }), send(tab, 'chat:send', { ...q, body: 'race' })]);
  expect(del).toEqual({ ok: true });
  for (const ack of [vote, answer]) if (!ack.ok) expect(ack.code).toBe('QUESTION_NOT_FOUND');
  expect((await db.query(`SELECT question_id FROM room_messages WHERE session_id=$1 AND question_id IS NOT NULL
    UNION ALL SELECT question_id FROM question_votes WHERE question_id=$2`, [ids.sessionId, q.questionId])).rows).toEqual([]);
});

test('older session questions cannot be deleted', async () => {
  const { ids, host, send } = await scene();
  const older = (await db.query(`INSERT INTO room_sessions(room_id,started_at,ended_at)
    VALUES($1,clock_timestamp()-interval '2 days',clock_timestamp()-interval '1 day') RETURNING id`, [ids.roomId])).rows[0];
  const q = (await db.query("INSERT INTO questions(room_id,session_id,body,is_anonymous) VALUES($1,$2,'older',false) RETURNING id",
    [ids.roomId, older.id])).rows[0];
  expect(await send(host, 'question:delete', { questionId: q.id })).toMatchObject({ code: 'QUESTION_NOT_FOUND' });
});
