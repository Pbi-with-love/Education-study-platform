import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup } from '../../helpers/groups.ts';
import { chat, say } from '../../helpers/notes.ts';
import { connect, setup, waitFor } from '../../helpers/socket.ts';

type Socket = Awaited<ReturnType<typeof connect>>;
const authorsCleared = 'room:authors-cleared';
const nobody = { senderUserId: null, senderName: 'Deleted user', senderAvatarUrl: null };
function collect(tab: Socket) {
  const events: { roomId: string; messageIds: string[] }[] = [];
  tab.on(authorsCleared, payload => events.push(payload));
  return events;
}
async function snapshot(tab: Socket, ids: { roomId: string; sessionId: string; lurk?: boolean }) {
  const result = await tab.timeout(3000).emitWithAck('room:join', ids);
  expect(result.ok).toBe(true);
  return result.data;
}

test('disconnect two tabs and outside socket, one departure, immediate host and controller', async () => {
  const { host, account, guest, ids } = await setup();
  const second = await connect(account.token), outside = await connect(account.token);
  expect((await second.emitWithAck('room:join', ids)).ok).toBe(true);
  const left: unknown[] = [], changes: unknown[] = [], controls: unknown[] = [];
  guest.on('participant:left', data => left.push(data));
  guest.on('participant:updated', data => changes.push(data));
  guest.on('room:controller', data => controls.push(data));
  const disconnected = [host,second,outside].map(tab => new Promise(resolve => tab.once('disconnect',resolve)));
  await api.delete('/api/users/me').set(account.auth).send({ password: 'password' }).expect(200);
  await Promise.all(disconnected);
  expect(await guest.emitWithAck('room:close', ids)).toEqual({ ok: true });
  expect(left).toEqual([{ roomId: ids.roomId, userId: account.user.id }]);
  expect(changes).toContainEqual(expect.objectContaining({ participant: expect.objectContaining({ role: 'host' }) }));
  expect(controls).toContainEqual(expect.objectContaining({ controllerUserId: expect.any(String) }));
});

test('anonymous question and report unchanged for moderator', async () => {
  const { account, host, guest, ids } = await setup();
  const mod = await register(), path = '/api/rooms/' + ids.roomId;
  await api.post(path+'/join').set(mod.auth).expect(200);
  await api.patch(path+'/members/'+mod.user.id).set(account.auth).send({ role:'moderator' }).expect(200);
  await host.emitWithAck('room:phase:set', { ...ids, phase:'DISCUSSION' });
  const update = waitFor<{ question: { id: string } }>(guest, 'question:updated');
  await host.emitWithAck('question:ask', { ...ids, body:'secret asker', isAnonymous:true });
  const targetId = (await update).question.id;
  await api.post('/api/reports').set(mod.auth).send({ roomId: ids.roomId, targetType:'question', targetId, reason:'spam' }).expect(201);
  async function visible() {
    const tab = await connect(mod.token);
    const result = await tab.emitWithAck('room:join', ids);
    const reports = (await api.get(path+'/reports').set(mod.auth).expect(200)).body.reports;
    expect(reports).toHaveLength(1);
    expect(result.data.questions).toHaveLength(1);
    return { questions: result.data.questions, reports };
  }
  const before = await visible();
  const events = collect(guest);
  await api.delete('/api/users/me').set(account.auth).send({ password:'password' }).expect(200);
  await snapshot(guest, ids);
  expect(events).toEqual([]);
  expect(await visible()).toEqual(before);
});

test('one committed deletion clears distinct visible message IDs in room-local batches', async () => {
  const { account, host, guest, ids } = await setup();
  const second = await setup(), unrelated = await setup();
  const g = await createGroup(account);
  const groupMember = await addMember(g.id, account);
  const groupOnly = await connect(groupMember.token);
  await chat(g.id, account);
  expect(await host.timeout(3000).emitWithAck('room:phase:set', { ...ids, phase: 'DISCUSSION' })).toEqual({ ok: true });
  const question = waitFor<{ question: { id: string } }>(guest, 'question:updated');
  expect(await host.timeout(3000).emitWithAck('question:ask', { ...ids, body: 'anonymous question', isAnonymous: true }))
    .toEqual({ ok: true });
  const questionId = (await question).question.id;
  const answer = await host.timeout(3000).emitWithAck('chat:send', { ...ids, questionId, body: 'retained answer' });
  expect(answer.data).toMatchObject({ questionId, senderUserId: account.user.id });
  const answerId = answer.data.id;
  expect(await host.timeout(3000).emitWithAck('question:accept', { ...ids, questionId, messageId: answerId }))
    .toEqual({ ok: true });
  const firstText = await say(ids.roomId, account, 'retained text');
  const otherText = await say(second.ids.roomId, account, 'other room text');
  const deleted = await say(ids.roomId, account), hidden = await say(ids.roomId, account);
  await db.query('UPDATE room_messages SET deleted_at=clock_timestamp() WHERE id=ANY($1)', [[deleted, hidden]]);
  await db.query('UPDATE room_messages SET hidden_at=clock_timestamp() WHERE id=$1', [hidden]);
  const bulk = (await db.query<{ id: string }>(`INSERT INTO room_messages(room_id,session_id,sender_user_id,body,created_at)
    SELECT $1,$2,$3,'older text',clock_timestamp()-interval '1 day' FROM generate_series(1,101) RETURNING id`,
    [ids.roomId, ids.sessionId, account.user.id])).rows.map(row => row.id);
  const prior = await snapshot(guest, ids);
  expect(prior.questions[0].acceptedAnswer).toMatchObject({ messageId: answerId, senderUserId: account.user.id });
  expect(prior.messages).toContainEqual(expect.objectContaining({ id: firstText, senderUserId: account.user.id }));
  const firstEvents = collect(guest), secondEvents = collect(second.guest);
  const unrelatedEvents = collect(unrelated.guest), groupEvents = collect(groupOnly);
  const otherTab = await connect(account.token);
  await snapshot(otherTab, ids);
  const disconnects = [host, otherTab].map(tab => waitFor(tab, 'disconnect'));
  const erase = () => api.delete('/api/users/me').set(account.auth).send({ password: 'password' });
  const outcomes = await Promise.all([erase(), erase()]);
  expect(outcomes.some(result => result.status === 200)).toBe(true);
  expect(outcomes.map(result => result.status).every(status => [200, 401, 403].includes(status))).toBe(true);
  await Promise.all(disconnects);
  const after = await snapshot(guest, ids);
  await snapshot(second.guest, second.ids);
  await snapshot(unrelated.guest, unrelated.ids);
  await snapshot(groupOnly, { ...unrelated.ids, lurk: true });
  expect(unrelatedEvents).toEqual([]);
  expect(groupEvents).toEqual([]);
  expect(firstEvents).toHaveLength(2);
  for (const payload of firstEvents) {
    expect(payload).toEqual({ roomId: ids.roomId, messageIds: expect.any(Array) });
    expect(payload.messageIds.length).toBeGreaterThan(0);
    expect(payload.messageIds.length).toBeLessThanOrEqual(100);
  }
  expect(firstEvents.flatMap(payload => payload.messageIds).sort()).toEqual([answerId, firstText, ...bulk].sort());
  expect(secondEvents).toEqual([{ roomId: second.ids.roomId, messageIds: [otherText] }]);
  expect(after.questions[0]).toMatchObject({ id: questionId, isAnonymous: true, author: null,
    acceptedAnswer: { messageId: answerId, body: 'retained answer', ...nobody } });
  for (const [id, body] of [[answerId, 'retained answer'], [firstText, 'retained text']])
    expect(after.messages).toContainEqual(expect.objectContaining({ id, body, ...nobody }));
});

test('failed credentials and a deletion rolled back at commit emit nothing', async () => {
  const { account, guest, ids } = await setup();
  const body = 'unchanged until deletion commits';
  const messageId = await say(ids.roomId, account, body);
  const events = collect(guest);
  const erase = (password: string) => api.delete('/api/users/me').set(account.auth).send({ password });
  const intact = async () => {
    const data = await snapshot(guest, ids);
    expect(events).toEqual([]);
    expect(data.messages).toContainEqual(expect.objectContaining({ id: messageId, body, senderUserId: account.user.id }));
  };
  expect((await erase('wrong password')).body.code).toBe('WRONG_PASSWORD');
  await intact();
  await db.query(`CREATE FUNCTION refuse_059_deletion() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'test account rollback'; END; $$;
    CREATE CONSTRAINT TRIGGER refuse_059_deletion AFTER DELETE ON users
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.id = '${account.user.id}')
      EXECUTE FUNCTION refuse_059_deletion()`);
  try {
    await erase('password').expect(500);
    await intact();
  } finally {
    await db.query('DROP TRIGGER refuse_059_deletion ON users; DROP FUNCTION refuse_059_deletion()');
  }
  await erase('password').expect(200);
  const data = await snapshot(guest, ids);
  expect(data.messages).toContainEqual(expect.objectContaining({ id: messageId, body, ...nobody }));
  expect(events).toEqual([{ roomId: ids.roomId, messageIds: [messageId] }]);
});
