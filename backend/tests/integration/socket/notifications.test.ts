import { expect, test } from 'vitest';
import { api, createRoom, db, iso, register, str } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, invite } from '../../helpers/groups.ts';
import {
  discussion, join, leave, list, refusing, replay, rows, settle, tab, types,
} from '../../helpers/notifications.ts';
import { drain } from '../../helpers/events.ts';

const person = (who: Awaited<ReturnType<typeof register>>) =>
  ({ userId: who.user.id, username: who.user.username, displayName: 'Ada', avatarUrl: who.user.avatarUrl ? str : null });
const shape = (extra: object) => ({
  id: str, createdAt: iso, isRead: false, actor: null, room: null, group: null,
  messageId: null, questionId: null, noteId: null, boardQuestionId: null, ...extra,
});

async function groupRoom() {
  const owner = await register(), member = await register();
  const { id: groupId } = await createGroup(owner);
  await api.post(gurl(groupId, '/join')).set(member.auth).send({ inviteCode: (await api
    .post(gurl(groupId, '/invite-link')).set(owner.auth).expect(201)).body.inviteLink.code }).expect(200);
  const other = await addMember(groupId, owner);
  const roomId: string = (await api.post(gurl(groupId, '/room')).set(owner.auth).expect(201)).body.room.id;
  const group = { id: groupId, name: 'Graph club', icon: 'book', color: 'blue' };
  return { owner, member, other, groupId, roomId, group };
}
const forget = (...people: { user: { id: string } }[]) =>
  db.query('DELETE FROM notifications WHERE user_id=ANY($1)', [people.map(p => p.user.id)]);

test('mention: every tab of each mentioned person, in the room or elsewhere or offline, and nobody else', async () => {
  const s = await discussion(2);
  const [host, member, third] = s.tabs;
  const second = await tab(member.who);
  const offline = await register(), elsewhere = await register(), stranger = await register();
  for (const who of [offline, elsewhere]) await join(s.roomId, who);
  const away = await tab(elsewhere), foreign = await tab(stranger);
  await settle(...s.tabs);
  const messageId = await s.mention(host, member.who, offline, elsewhere);
  await settle(...s.tabs, second, away, foreign);
  const room = { id: s.roomId, slug: str, title: 'Graphs' };
  const expected = shape({ type: 'mention', actor: person(host.who), room, messageId });
  for (const t of [member, second, away])
    expect(t.got).toEqual([{ notification: expected, unread: 1 }]);
  for (const t of [host, third, foreign]) expect(t.got).toEqual([]);
  expect((await list(offline)).notifications).toEqual([expected]);
  await replay('message.mentioned');
  await settle(...s.tabs, second, away);
  expect(member.got).toHaveLength(1);
  expect(await types(member.who)).toEqual(['mention']);
  expect(await types(stranger)).toEqual([]);
});

test('mention in a group names the group and no room', async () => {
  const g = await groupRoom();
  const live = await tab(g.member);
  const messageId = (await api.post(gurl(g.groupId, '/messages')).set(g.owner.auth).send({
    body: '@' + g.member.credentials.username, mentionIds: [g.member.user.id], clientMessageId: crypto.randomUUID(),
  }).expect(201)).body.message.id;
  await settle(live);
  expect(live.got.filter(n => n.notification.type === 'mention').map(n => n.notification))
    .toEqual([shape({ type: 'mention', actor: person(g.owner), group: g.group, messageId })]);
});

test('question_answered to the asker only, answer_accepted without an actor, once however often', async () => {
  const s = await discussion(3);
  const [asker, first, second, bystander] = s.tabs;
  const askerTab = await tab(asker.who);
  await settle(...s.tabs);
  const questionId = await s.ask(asker);
  const one = await s.say(first, { questionId, body: 'one' });
  const two = await s.say(second, { questionId, body: 'two' });
  await settle(...s.tabs, askerTab);
  const room = { id: s.roomId, slug: str, title: 'Graphs' };
  const answered = (who: typeof first, messageId: string) =>
    shape({ type: 'question_answered', actor: person(who.who), room, messageId, questionId });
  for (const t of [asker, askerTab])
    expect(t.got).toEqual([{ notification: answered(first, one), unread: 1 },
      { notification: answered(second, two), unread: 2 }]);
  for (const t of [first, second, bystander]) expect(t.got).toEqual([]);
  for (const messageId of [one, two, one, two, one]) await s.accept(asker, questionId, messageId);
  await settle(...s.tabs, askerTab);
  await replay('question.answered');
  await replay('answer.accepted');
  await settle(...s.tabs, askerTab);
  for (const [t, messageId] of [[first, one], [second, two]] as const)
    expect(t.got).toEqual([{ unread: 1,
      notification: shape({ type: 'answer_accepted', room, messageId, questionId }) }]);
  expect(await types(asker.who)).toEqual(['question_answered', 'question_answered']);
  expect(bystander.got).toEqual([]);
});

test('the own answer of the asker makes no event and no notification, accepted or not', async () => {
  const s = await discussion(1);
  const [host, asker] = s.tabs;
  await settle(...s.tabs);
  const questionId = await s.ask(asker);
  const messageId = await s.say(asker, { questionId, body: 'mine' });
  await s.accept(host, questionId, messageId);
  await settle(...s.tabs);
  expect([host.got, asker.got]).toEqual([[], []]);
  expect((await db.query("SELECT 1 FROM domain_events WHERE type='question.answered' AND room_id=$1",
    [s.roomId])).rows).toEqual([]);
});

test('a repeated message makes one question.answered event', async () => {
  const s = await discussion(1);
  const [asker, member] = s.tabs;
  const questionId = await s.ask(asker);
  const data = { questionId, body: 'yes', clientMessageId: crypto.randomUUID() };
  const messageId = await s.say(member, data);
  expect(await s.say(member, data)).toBe(messageId);
  expect((await db.query(`SELECT room_id,session_id,user_id,payload FROM domain_events
    WHERE type='question.answered' AND room_id=$1`, [s.roomId])).rows).toEqual([{ room_id: s.roomId,
    session_id: s.sessionId, user_id: asker.who.user.id, payload: { questionId, messageId } }]);
});

test('session.started is written once by each way of opening a session', async () => {
  const who = await register(), other = await register();
  const hostRequest = crypto.randomUUID();
  const room = await createRoom(who, undefined, { requestId: hostRequest });
  const events = async () => (await db.query(`SELECT session_id,user_id,payload FROM domain_events
    WHERE type='session.started' AND room_id=$1 ORDER BY id`, [room.id])).rows;
  const first = { session_id: room.activeSessionId, user_id: who.user.id, payload: {} };
  const otherRequest = crypto.randomUUID();
  await api.post('/api/rooms/' + room.id + '/join').set(other.auth).send({ requestId: otherRequest }).expect(200);
  expect(await events()).toEqual([first]);
  await cancelPending(other, otherRequest);
  await cancelPending(who, hostRequest);
  const next = await join(room.id, other);
  expect(await events()).toEqual([first, { session_id: next, user_id: other.user.id, payload: {} }]);
});

const cancelPending = (who: Awaited<ReturnType<typeof register>>, requestId: string) =>
  api.delete('/api/library/entries/' + requestId).set(who.auth)
    .expect(200, { ok: true, entry: { requestId, state: 'released' } });

test('group_session_started: members but the starter and those inside, once in 60 minutes', async () => {
  const g = await groupRoom();
  const starter = await tab(g.owner), member = await tab(g.member), other = await tab(g.other);
  const start = async (requestId: string) =>
    (await api.post('/api/rooms/' + g.roomId + '/join').set(g.owner.auth).send({ requestId }).expect(200)).body.sessionId;
  const firstRequest = crypto.randomUUID();
  const sessionId = await start(firstRequest);
  await settle(starter, member, other);
  const expected = shape({ type: 'group_session_started', actor: person(g.owner), group: g.group,
    room: { id: g.roomId, slug: str, title: 'Graph club' } });
  for (const t of [member, other]) expect((await list(t.who)).notifications).toEqual([expected]);
  expect(await types(g.owner)).toEqual([]);
  expect(starter.got).toEqual([]);

  // A session that dropped and started again does not call everybody again.
  await cancelPending(g.owner, firstRequest);
  const nextRequest = crypto.randomUUID();
  const next = await start(nextRequest);
  expect(next).not.toBe(sessionId);
  await settle(member, other);
  await replay('session.started');
  expect(await types(g.member)).toEqual(['group_session_started']);
  await db.query("UPDATE notifications SET created_at=created_at-interval '61 minutes' WHERE user_id=ANY($1)",
    [[g.member.user.id, g.other.user.id]]);
  await cancelPending(g.owner, nextRequest);
  await join(g.roomId, g.owner);
  await drain();
  expect(await types(g.member)).toEqual(['group_session_started', 'group_session_started']);

  // Whoever is visibly in the room when it is handled gets nothing.
  await join(g.roomId, g.member);
  expect((await member.send('room:join', { roomId: g.roomId })).ok).toBe(true);
  await forget(g.member, g.other);
  member.got.length = other.got.length = 0;
  await db.query(`UPDATE domain_events SET processed_at=NULL WHERE id=(SELECT max(id) FROM domain_events
    WHERE type='session.started' AND room_id=$1)`, [g.roomId]);
  await settle(member, other);
  expect(member.got).toEqual([]);
  expect(other.got).toEqual([{ notification: expected, unread: 1 }]);
});

test('two runners at once call a member once for a group', async () => {
  const g = await groupRoom();
  await join(g.roomId, g.owner);
  await drain();
  await forget(g.member, g.other);
  // Two sessions of the same group, handled at the same time.
  await db.query(`INSERT INTO domain_events(type,room_id,session_id,user_id)
    SELECT 'session.started',$1,gen_random_uuid(),$2 FROM generate_series(1,2)`, [g.roomId, g.owner.user.id]);
  const { runJob } = await import('../../helpers/boot.ts');
  const held = await db.connect();
  try {
    await held.query('BEGIN');
    await held.query('LOCK TABLE notifications IN SHARE MODE');
    const jobs = runJob('events');
    const { processEvents } = await import('../../../src/platform/events.ts');
    const { createContainer } = await import('../../../src/main/container.ts');
    const { config } = await import('../../../src/platform/config.ts');
    const second = createContainer(config, { write() {} });
    const pg = await import('pg');
    const pool = new pg.default.Pool({ connectionString: config.databaseUrl });
    const other = processEvents(pool, second.logger, second.eventHandlers);
    await held.query('COMMIT');
    await Promise.all([jobs, other]);
    await pool.end();
    await second.closeStores();
  } finally { held.release(true); }
  await drain();
  expect(await types(g.member)).toEqual(['group_session_started']);
});

test('a room without a group calls nobody', async () => {
  const s = await discussion(1);
  await settle(...s.tabs);
  expect([await types(s.accounts[0]), await types(s.accounts[1])]).toEqual([[], []]);
});

test('group_invited to the invited person, once; a withdrawn invitation makes nothing', async () => {
  const owner = await register(), who = await register(), stranger = await register();
  const { id } = await createGroup(owner);
  const live = await tab(who), foreign = await tab(stranger), inviter = await tab(owner);
  await invite(id, owner, who.credentials.username).expect(201);
  await settle(live, foreign, inviter);
  const expected = shape({ type: 'group_invited', actor: person(owner),
    group: { id, name: 'Graph club', icon: 'book', color: 'blue' } });
  expect(live.got).toEqual([{ notification: expected, unread: 1 }]);
  expect([foreign.got, inviter.got]).toEqual([[], []]);
  await replay('group.invited');
  expect(await types(who)).toEqual(['group_invited']);
  await api.delete(gurl(id, '/invitations/' + who.user.id)).set(owner.auth).expect(200);
  await forget(who);
  await replay('group.invited');
  expect(await types(who)).toEqual([]);
});

test.each(['mention', 'question_answered', 'answer_accepted', 'group_session_started', 'group_invited'])(
  '%s switched off is not stored or sent, and on again brings nothing back', async type => {
    const s = await discussion(1);
    const [asker, member] = s.tabs;
    const g = await groupRoom();
    const who = type === 'question_answered' ? asker.who : type === 'group_invited' ? await register()
      : type === 'group_session_started' ? g.member : member.who;
    const put = (on: boolean) => api.put('/api/notifications/settings').set(who.auth).send({ [type]: on }).expect(200);
    await put(false);
    const live = await tab(who);
    if (type === 'mention') await s.mention(asker, member.who);
    if (type === 'question_answered' || type === 'answer_accepted') {
      const questionId = await s.ask(asker);
      const messageId = await s.say(member, { questionId, body: 'a' });
      await s.accept(asker, questionId, messageId);
    }
    if (type === 'group_session_started') await join(g.roomId, g.owner);
    if (type === 'group_invited') await invite(g.groupId, g.owner, who.credentials.username).expect(201);
    await settle(live);
    await put(true);
    await settle(live);
    expect((await types(who)).filter(t => t === type)).toEqual([]);
    expect(live.got.filter(n => n.notification.type === type)).toEqual([]);
  });

test('a failing handler leaves message, answer, accept, join and invitation saved', async () => {
  const s = await discussion(1);
  const [asker, member] = s.tabs;
  const g = await groupRoom();
  const who = await register();
  await settle(...s.tabs);
  const live = await tab(member.who);
  await refusing('', async () => {
    await s.mention(asker, member.who);
    const questionId = await s.ask(asker);
    const messageId = await s.say(member, { questionId, body: 'a' });
    await s.accept(asker, questionId, messageId);
    await join(g.roomId, g.owner);
    await invite(g.groupId, g.owner, who.credentials.username).expect(201);
    const { runJob } = await import('../../helpers/boot.ts');
    await runJob('events');
    expect((await db.query('SELECT accepted_message_id FROM questions WHERE id=$1', [questionId])).rows)
      .toEqual([{ accepted_message_id: messageId }]);
    expect((await db.query('SELECT 1 FROM group_invitations WHERE user_id=$1', [who.user.id])).rowCount).toBe(1);
    expect((await db.query(`SELECT DISTINCT type FROM domain_events WHERE attempts>0 AND processed_at IS NULL
      AND type<>'session.joined' ORDER BY type`)).rows.map(r => r.type)).toEqual(
      ['answer.accepted', 'group.invited', 'message.mentioned', 'question.answered', 'session.started']);
    expect(live.got).toEqual([]);
  });
  await settle(live);
  expect((await types(member.who)).sort()).toEqual(['answer_accepted', 'mention']);
  expect(await types(asker.who)).toEqual(['question_answered']);
  expect(await types(who)).toEqual(['group_invited']);
  expect(await types(g.member)).toContain('group_session_started');
  expect((await rows(member.who)).map(r => r.source_key.split(':')[0]).sort()).toEqual(['accepted', 'mention']);
});

test('a mention of someone who lost access before it is handled leaves no trace', async () => {
  const s = await discussion(1);
  const [host, member] = s.tabs;
  const g = await groupRoom();
  await s.mention(host, member.who);
  await api.post(gurl(g.groupId, '/messages')).set(g.owner.auth).send({ body: '@' + g.member.credentials.username,
    mentionIds: [g.member.user.id], clientMessageId: crypto.randomUUID() }).expect(201);
  await settle(member);
  await forget(member.who, g.member);
  await api.patch('/api/rooms/' + s.roomId + '/members/' + member.who.user.id).set(host.who.auth)
    .send({ action: 'ban' }).expect(200);
  await api.post(gurl(g.groupId, '/leave')).set(g.member.auth).expect(200);
  const live = [await tab(member.who), await tab(g.member)];
  await replay('message.mentioned');
  await settle(...live);
  expect(live.flatMap(t => t.got)).toEqual([]);
  expect([await types(member.who), await types(g.member)]).toEqual([[], []]);
});

const ban = (roomId: string, host: Awaited<ReturnType<typeof register>>, who: Awaited<ReturnType<typeof register>>) =>
  api.patch('/api/rooms/' + roomId + '/members/' + who.user.id).set(host.auth).send({ action: 'ban' }).expect(200);

test('a banned asker is told nothing about an answer', async () => {
  const s = await discussion(2);
  const [host, asker, answerer] = s.tabs;
  const questionId = await s.ask(asker);
  await settle(...s.tabs);
  await ban(s.roomId, host.who, asker.who);
  const live = await tab(asker.who);
  await s.say(answerer, { questionId, body: 'late' });
  await settle(live, asker);
  expect([live.got, asker.got]).toEqual([[], []]);
  expect(await types(asker.who)).toEqual([]);
});

test('a banned answerer is told nothing about the accept', async () => {
  const s = await discussion(2);
  const [host, asker, answerer] = s.tabs;
  const questionId = await s.ask(asker);
  const messageId = await s.say(answerer, { questionId, body: 'a' });
  await settle(...s.tabs);
  await ban(s.roomId, host.who, answerer.who);
  const live = await tab(answerer.who);
  await s.accept(asker, questionId, messageId);
  await settle(live, answerer);
  expect([live.got, answerer.got]).toEqual([[], []]);
  expect(await types(answerer.who)).toEqual([]);
});

test('an asker who left the room normally still gets the answer', async () => {
  const s = await discussion(2);
  const [, asker, answerer] = s.tabs;
  const questionId = await s.ask(asker);
  expect((await asker.send('room:leave', { roomId: s.roomId, sessionId: s.sessionId })).ok).toBe(true);
  await leave(s.roomId, s.sessionId, asker.who);
  await s.say(answerer, { questionId, body: 'a' });
  await settle(asker);
  expect(asker.got.map(n => n.notification.type)).toEqual(['question_answered']);
});

test('group_session_started leaves out a member banned from the group room', async () => {
  const g = await groupRoom();
  await join(g.roomId, g.owner);
  await join(g.roomId, g.member);
  await drain();
  await forget(g.member, g.other);
  await ban(g.roomId, g.owner, g.member);
  const live = await tab(g.member);
  await replay('session.started');
  await settle(live);
  expect(live.got).toEqual([]);
  expect(await types(g.member)).toEqual([]);
  expect(await types(g.other)).toEqual(['group_session_started']);
});

test('a suspended account gets no notification', async () => {
  const s = await discussion(1);
  const [host, member] = s.tabs;
  await db.query("UPDATE users SET status='suspended' WHERE id=$1", [member.who.user.id]);
  await db.query(`INSERT INTO domain_events(type,room_id,user_id,payload) VALUES('message.mentioned',$1,$2,$3)`,
    [s.roomId, member.who.user.id, { messageId: await s.say(host, { body: 'hi' }) }]);
  await drain();
  expect(await types(member.who)).toEqual([]);
});
