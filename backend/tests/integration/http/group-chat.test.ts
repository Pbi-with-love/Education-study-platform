import { expect, test } from 'vitest';
import { api, db, register, iso, str } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';
import { setup } from '../../helpers/socket.ts';

const path = (id: string) => gurl(id, '/messages');
const send = (id: string, who: Account, body = 'a', clientMessageId: string = crypto.randomUUID()) =>
  api.post(path(id)).set(who.auth).send({ body, clientMessageId });
const read = (id: string, who: Account) => api.get(path(id)).set(who.auth);
const remove = (id: string, who: Account, msg: string) => api.delete(path(id)+'/'+msg).set(who.auth);

test('trim, boundaries, parallel and later retry, other group, sender and tombstone', async () => {
  const who = await register(), { id } = await createGroup(who), key = crypto.randomUUID();
  await api.post(path(id)).set(who.auth).send({ body: 'x' }).expect(400);
  for (const body of [' ', 'x'.repeat(4001)]) await send(id, who, body).expect(400);
  const pair = await Promise.all([send(id, who, ' a ', key), send(id, who, ' a ', key)]);
  expect(pair.map(r => r.status).sort()).toEqual([200,201]);
  const { message } = pair[0].body;
  expect(message).toEqual({ id: str, groupId: id, body: 'a', createdAt: iso, senderUserId: who.user.id,
    senderName: 'Ada', senderAvatarUrl: str, mentions: [] });
  expect(pair[1].body).toEqual({ ok: true, message });
  await send(id, who, 'x'.repeat(4000)).expect(201);
  await send(id, who, 'different', key).expect(200, { ok: true, message });
  expect((await send((await createGroup(who)).id, who, 'x', key).expect(400)).body.code).toBe('INVALID_INPUT');
  await send(id, await addMember(id, who), 'x', key).expect(201);
  expect((await read(id, who)).body.messages).toHaveLength(3);
  await remove(id, who, message.id).expect(200);
  expect((await send(id, who, 'x', key).expect(404)).body.code).toBe('MESSAGE_NOT_FOUND');
});

test('six sends across both places share one window', async () => {
  const { account, host, ids } = await setup(false), { id } = await createGroup(account);
  await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
  for (let i=0;i<3;i++) expect((await host.emitWithAck('chat:send', { ...ids, body:'x' })).ok).toBe(true);
  await send(id,account).expect(201);
  await send(id,account).expect(201);
  expect((await send(id,account).expect(429)).body.code).toBe('RATE_LIMITED');
});

test('foreign keys, cursors, reactions, answers and removal never cross places', async () => {
  const { account, host, ids } = await setup(false), { id } = await createGroup(account);
  await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
  const key = crypto.randomUUID(), roomKey = crypto.randomUUID();
  const msg = (await send(id,account,'secret',key).expect(201)).body.message.id;
  const chat = (clientMessageId: string) => host.emitWithAck('chat:send',{ ...ids, body:'ok',clientMessageId });
  expect((await chat(key)).code).toBe('INVALID_INPUT');
  const room = (await chat(roomKey)).data.id;
  expect((await send(id,account,'x',roomKey).expect(400)).body.code).toBe('INVALID_INPUT');
  for (const foreign of [room,(await send((await createGroup(account)).id,account).expect(201)).body.message.id]) {
    expect((await read(id,account).query({before:foreign}).expect(404)).body.code).toBe('MESSAGE_NOT_FOUND');
    expect((await remove(id,account,foreign).expect(404)).body.code).toBe('MESSAGE_NOT_FOUND');
  }
  const history = () => api.get('/api/rooms/'+ids.roomId+'/messages').set(account.auth);
  await history().query({before:msg}).expect(404);
  for (const event of ['message:delete','reaction:send','reaction:remove'])
    expect((await host.emitWithAck(event,{ ...ids,messageId:msg,reaction:'🔥' })).code).toBe('MESSAGE_NOT_FOUND');
  await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
  await host.emitWithAck('question:ask',{...ids,body:'why?',isAnonymous:false});
  const questionId = (await db.query('SELECT id FROM questions WHERE room_id=$1',[ids.roomId])).rows[0].id;
  expect((await host.emitWithAck('question:accept',{...ids,questionId,messageId:msg})).code).toBe('MESSAGE_NOT_FOUND');
  const snapshot = (await host.emitWithAck('room:join',ids)).data;
  expect(snapshot.questions[0].answerCount).toBe(0);
  expect(JSON.stringify(snapshot)).not.toContain(msg);
  for (const url of ['/api/rooms/knowledge-feed','/api/sessions/'+ids.sessionId+'/summary','/api/rooms/'+ids.roomId+'/messages'])
    expect((await api.get(url).set(account.auth).expect(200)).text).not.toContain(msg);
});

test('newcomer pages 120 tied rows once including deleted cursor', async () => {
  const who = await register(), {id} = await createGroup(who);
  const rows = (await db.query(`INSERT INTO room_messages(group_id,sender_user_id,body,created_at)
    SELECT $1,$2,'x','2025-01-01' FROM generate_series(1,120) RETURNING id`,[id,who.user.id])).rows.map(r=>r.id).sort();
  const member = await addMember(id,who);
  let before;
  for (const start of [70,20,0]) {
    const page = (await read(id,member).query({before}).expect(200)).body;
    expect(page.hasMore).toBe(start>0);
    expect(page.messages.map((m:{id:string})=>m.id)).toEqual(rows.slice(start,start+(start?50:20)));
    before = rows[start];
    await remove(id,who,before).expect(200);
  }
});

test('member denied, sender owner moderator can remove twice', async () => {
  const owner = await register(), {id} = await createGroup(owner);
  const sender = await addMember(id,owner), member = await addMember(id,owner), mod = await addMember(id,owner,'moderator');
  for (const by of [sender,owner,mod]) {
    const msg = (await send(id,sender).expect(201)).body.message.id;
    expect((await remove(id,member,msg).expect(403)).body.code).toBe('NOT_YOUR_MESSAGE');
    for (let i=0;i<2;i++) await remove(id,by,msg).expect(200,{ok:true});
    expect((await read(id,owner)).body.messages).toEqual([]);
  }
});

test('former sender and stranger denied everywhere, name stays until account deletion, group cascades', async () => {
  const owner = await register(), {id} = await createGroup(owner), sender = await addMember(id,owner);
  const key = crypto.randomUUID(), msg = (await send(id,sender,'x',key).expect(201)).body.message.id;
  await api.post(gurl(id,'/leave')).set(sender.auth).expect(200);
  for (const who of [sender,await register()])
    for (const req of [read(id,who),send(id,who),send(id,who,'x',key),remove(id,who,msg)])
      expect((await req.expect(404)).body.code).toBe('GROUP_NOT_FOUND');
  expect((await read(id,owner)).body.messages[0].senderName).toBe('Ada');
  await api.delete('/api/users/me').set(sender.auth).send({password:'password'}).expect(200);
  expect((await read(id,owner)).body.messages[0]).toMatchObject({senderName:'Deleted user',senderUserId:null});
  await api.post(gurl(id,'/leave')).set(owner.auth).expect(200);
  expect((await db.query('SELECT id FROM room_messages WHERE id=$1',[msg])).rows).toEqual([]);
});

test('queued send rechecks membership after concurrent removal commits',async()=>{
  const owner=await register(),{id}=await createGroup(owner),member=await addMember(id,owner);
  const c=await db.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM study_groups WHERE id=$1 FOR NO KEY UPDATE',[id]);
    await c.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2',[id,member.user.id]);
    const pending=send(id,member).then(r=>r);
    await expect.poll(async()=> (await db.query(
      'SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))',
      [(await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid])).rowCount,{timeout:3000}).toBeGreaterThan(0);
    await c.query('COMMIT');
    expect((await pending).body.code).toBe('GROUP_NOT_FOUND');
    expect((await read(id,owner)).body.messages).toEqual([]);
  } finally { await c.query('ROLLBACK'); c.release(); }
});
