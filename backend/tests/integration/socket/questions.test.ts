import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, db, register, iso } from '../../helpers/fixtures.ts';
import { setup, connect } from '../../helpers/socket.ts';

type Client = Awaited<ReturnType<typeof connect>>;
async function fixture() {
  const room = await setup();
  const { host,ids } = room;
  const send = (s:Client,event:string,data = {}) => s.timeout(5000).emitWithAck(event,{ ...ids,...data });
  const updates: {id:string;voteCount:number;answerCount:number}[] = [];
  host.on('question:updated', ({question}) => updates.push(question));
  async function ask(body = ' q ', isAnonymous = false) {
    expect(await send(host,'question:ask',{body,isAnonymous})).toEqual({ok:true});
    return updates.at(-1)!.id;
  }
  const snapshot = async (s = host) => (await send(s,'room:join')).data;
  return { ...room, send, updates, ask, snapshot };
}

test('named, validation, phases and running timer, independent limits across tabs', async () => {
  const { host,guest,account,ask,updates,send } = await fixture();
  for (const data of [{body:'x'},{body:' ',isAnonymous:true},{body:'x'.repeat(1001),isAnonymous:false}])
    expect(await send(host,'question:ask',data)).toMatchObject({code:'INVALID_INPUT'});
  const questionId = await ask();
  expect(updates[0]).toEqual({id:questionId,body:'q',createdAt:iso,isAnonymous:false,author:{
    displayName:'Ada',userId:account.user.id,avatarUrl:account.user.avatarUrl
  },voteCount:0,answerCount:0,acceptedAnswer:null});
  const answer = { body:'yes',questionId };
  expect(await send(host,'chat:send',answer)).toMatchObject({code:'CHAT_LOCKED'});
  await send(host,'room:phase:set',{phase:'DISCUSSION'});
  const messageId = (await send(guest,'chat:send',answer)).data.id;
  expect(await send(host,'pomodoro:start')).toEqual({ok:true});
  for (const phase of ['DISCUSSION','PROBLEM','SOLUTION']) {
    expect(await send(host,'room:phase:set',{phase})).toEqual({ok:true});
    const id = await ask('a'.repeat(1000),true);
    expect(await send(guest,'question:vote',{questionId:id,vote:true})).toEqual({ok:true});
    expect(await send(host,'question:accept',{questionId,messageId})).toEqual({ok:true});
  }
  const tab = await connect(account.token);
  await send(tab,'room:join');
  await ask();
  expect(await send(tab,'question:ask',{body:'q',isAnonymous:true})).toMatchObject({code:'RATE_LIMITED'});
  expect(await send(guest,'question:ask',{body:'q',isAnonymous:true})).toEqual({ok:true});
  for (let i=0;i<4;i++) expect((await send(guest,'chat:send',answer)).ok).toBe(true);
  expect(await send(guest,'chat:send',{body:'plain'})).toMatchObject({code:'RATE_LIMITED'});
});

test('vote retries and removal, reconnect, two lock contenders see both votes', async () => {
  const { host,guest,ask,send,snapshot,updates,ids } = await fixture();
  const questionId = await ask();
  const mine = vi.fn();
  guest.on('question:mine',mine);
  const vote = (s:Client,vote=true) => send(s,'question:vote',{questionId,vote});
  for (const wanted of [true,true,false,false]) expect(await vote(guest,wanted)).toEqual({ok:true});
  expect(mine).toHaveBeenCalledTimes(2);
  expect(mine).toHaveBeenLastCalledWith({roomId:ids.roomId,askedIds:[],votedIds:[]});
  const member = await register();
  await api.post('/api/rooms/'+ids.roomId+'/join').set(member.auth).expect(200);
  const third = await connect(member.token);
  await snapshot(third);
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM questions WHERE id=$1 FOR UPDATE',[questionId]);
    const both = Promise.all([vote(guest),vote(third)]);
    await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
      WHERE datname=current_database() AND wait_event_type='Lock'`)).rowCount).toBeGreaterThanOrEqual(2));
    await lock.query('COMMIT');
    expect(await both).toEqual([{ok:true},{ok:true}]);
  } finally { lock.release(true); }
  expect((await snapshot(host)).myQuestions).toEqual({askedIds:[questionId],votedIds:[]});
  expect(updates.map(q=>q.voteCount)).toEqual([0,1,0,1,2]);
  expect((await snapshot(await connect(member.token))).myQuestions).toEqual({askedIds:[],votedIds:[questionId]});
});

test('answer retry, HTTP and snapshot, accept retries, deletion and exact domain events', async () => {
  const { guest,account,ids,host,ask,send,snapshot,updates } = await fixture();
  const questionId = await ask(), second = await ask('two',true);
  await send(host,'room:phase:set',{phase:'DISCUSSION'});
  const answer = {questionId,body:'first',clientMessageId:crypto.randomUUID()};
  const ack = await send(guest,'chat:send',answer);
  expect(ack.data).toMatchObject(answer);
  for (const id of [questionId,second])
    expect(await send(guest,'chat:send',{...answer,body:'changed',questionId:id})).toEqual(ack);
  const messageId = ack.data.id;
  const path = '/api/rooms/'+ids.roomId;
  for (const res of [await api.get(path+'/messages').set(account.auth),await api.post(path+'/join').set(account.auth)])
    expect(res.body.messages).toMatchObject([{questionId}]);
  expect((await snapshot()).messages).toMatchObject([{questionId}]);
  const accept = (s:Client,id=questionId) => send(s,'question:accept',{questionId:id,messageId});
  for (const id of [questionId,second]) expect(await accept(guest,id)).toMatchObject({code:'NOT_ASKER'});
  expect(await accept(host,second)).toMatchObject({code:'MESSAGE_NOT_FOUND'});
  for (let i=0;i<2;i++) expect(await accept(host)).toEqual({ok:true});
  expect(updates).toHaveLength(4);
  expect(updates.at(-1)).toMatchObject({answerCount:1,acceptedAnswer:{messageId,body:'first',senderUserId:ack.data.senderUserId}});
  await db.query('UPDATE room_messages SET deleted_at=clock_timestamp() WHERE id=$1',[messageId]);
  expect(await accept(host)).toMatchObject({code:'MESSAGE_NOT_FOUND'});
  expect((await snapshot()).questions[0]).toMatchObject({answerCount:0,acceptedAnswer:null});
  expect((await api.get('/api/sessions/'+ids.sessionId+'/summary').set(account.auth)).body.summary.questions)
    .toEqual({total:2,answered:0});
  expect((await db.query(`SELECT type,user_id,payload FROM domain_events WHERE session_id=$1
    AND type IN ('question.asked','answer.accepted') ORDER BY id`,[ids.sessionId])).rows).toEqual([
    {type:'question.asked',user_id:account.user.id,payload:{questionId,isAnonymous:false}},
    {type:'question.asked',user_id:account.user.id,payload:{questionId:second,isAnonymous:true}},
    {type:'answer.accepted',user_id:ack.data.senderUserId,payload:{questionId,messageId}},
  ]);
});

test('foreign and prior session ids precede policy, fresh lists', async () => {
  const { host,guest,ask,send,snapshot } = await fixture();
  const questionId = await ask();
  const other = await fixture();
  await send(host,'room:leave');
  await send(guest,'room:leave');
  expect(await snapshot()).toMatchObject({questions:[],myQuestions:{askedIds:[],votedIds:[]}});
  for (const command of ['question:vote','question:accept','chat:send']) {
    const data = { questionId,vote:true,messageId:crypto.randomUUID(),body:'a' };
    for (const result of [await send(host,command,data),await other.send(other.host,command,data)])
      expect(result).toMatchObject({code:'QUESTION_NOT_FOUND'});
  }
});

test('stand-in accepts while absent host loses member access', async () => {
  const {host,guest,account,ids,send,ask} = await fixture();
  const questionId = await ask();
  await send(host,'room:phase:set',{phase:'DISCUSSION'});
  const messageId = (await send(guest,'chat:send',{questionId,body:'a'})).data.id;
  await send(host,'room:leave');
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '121 seconds',
    left_at=left_at-interval '121 seconds', last_seen_at=last_seen_at-interval '121 seconds' WHERE session_id=$1 AND user_id=$2`,[ids.sessionId,account.user.id]);
  expect(await send(host,'question:accept',{questionId,messageId})).toMatchObject({code:'NOT_IN_ROOM'});
  expect(await send(guest,'question:accept',{questionId,messageId})).toEqual({ok:true});
});

test('constant snapshot queries at 2, 20 and newest 100', async () => {
  const {account,ids,snapshot} = await fixture();
  const counts = [];
  for (const [start,end] of [[1,2],[3,20],[21,101]]) {
    await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous,created_at)
      SELECT $1,$2,$3,i::text,false,clock_timestamp()+i*interval '1 second' FROM generate_series($4::int,$5::int)i`,
      [ids.roomId,ids.sessionId,account.user.id,start,end]);
    const spy = vi.spyOn(pg.Client.prototype,'query');
    const before = performance.now();
    try {
      const result = await snapshot();
      counts.push(spy.mock.calls.length);
      expect(result.questions.map((q:{body:string})=>q.body)).toEqual(Array.from({length:Math.min(end,100)},(_,i)=>String(i+Math.max(1,end-99))));
      expect(result.myQuestions.askedIds).toHaveLength(end);
      if (end===101) console.log('snapshot100',counts,performance.now()-before);
    } finally { spy.mockRestore(); }
  }
  expect(counts[0]).toEqual(expect.any(Number));
  expect(new Set(counts).size).toBe(1);
});

test('moderator demoted while accept waits on the question loses control', async () => {
  const { host, guest, account, ids, ask, send } = await fixture();
  const questionId = await ask();
  await send(host, 'room:phase:set', { phase: 'DISCUSSION' });
  const messageId = (await send(guest, 'chat:send', { questionId, body: 'answer' })).data.id;
  const mod = await register();
  const path = '/api/rooms/' + ids.roomId;
  await api.post(path + '/join').set(mod.auth).expect(200);
  const socket = await connect(mod.token);
  await send(socket, 'room:join');
  const change = (role: string) => api.patch(path + '/members/' + mod.user.id).set(account.auth).send({ role }).expect(200);
  await change('moderator');
  await send(host, 'room:leave');
  await db.query(`UPDATE session_participants SET joined_at=joined_at-interval '121 seconds',
    left_at=left_at-interval '121 seconds', last_seen_at=last_seen_at-interval '121 seconds'
    WHERE session_id=$1 AND user_id=$2`, [ids.sessionId, account.user.id]);
  expect((await send(socket, 'room:join')).data.controllerUserId).toBe(mod.user.id);
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM questions WHERE id=$1 FOR UPDATE', [questionId]);
    const pending = send(socket, 'question:accept', { questionId, messageId });
    await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
      WHERE datname=current_database() AND wait_event_type='Lock' AND query ILIKE '%FROM questions%'`)).rowCount).toBe(1));
    await change('member');
    await lock.query('COMMIT');
    expect(await pending).toMatchObject({ code: 'NOT_ASKER' });
    expect((await db.query('SELECT accepted_message_id FROM questions WHERE id=$1', [questionId])).rows[0].accepted_message_id).toBeNull();
  } finally {
    lock.release(true);
  }
});
