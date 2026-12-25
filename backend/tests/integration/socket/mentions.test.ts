import { test, expect, vi } from 'vitest';
import pg from 'pg';
import { api, db, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl } from '../../helpers/groups.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

test('room and group readers, banned, former, outsider, self, absent, case and spaces, retries and all views',async()=>{
  const owner=await register(),{id}=await createGroup(owner);
  const groupOnly=await addMember(id,owner), banned=await addMember(id,owner);
  const former=await addMember(id,owner), missing=await addMember(id,owner);
  const guest=await register(), stranger=await register();
  await db.query("UPDATE user_profiles SET username='Space Name' WHERE user_id=$1",[groupOnly.user.id]);
  await api.post(gurl(id,'/leave')).set(former.auth).expect(200);
  const roomId=(await api.post(gurl(id,'/room')).set(owner.auth).expect(201)).body.room.id;
  const path='/api/rooms/'+roomId;
  const join=()=>api.post(path+'/join').set(owner.auth).expect(200);
  await join();
  const host=await connect(owner.token);
  const snapshot=async()=> (await host.emitWithAck('room:join',{roomId})).data;
  const sessionId=(await snapshot()).sessionId;
  await host.emitWithAck('room:phase:set',{roomId,sessionId,phase:'DISCUSSION'});
  for(const [who,status] of [[guest,'active'],[banned,'banned']] as const)
    await db.query('INSERT INTO room_members(room_id,user_id,member_status) VALUES ($1,$2,$3)',[roomId,who.user.id,status]);
  const people=[owner,banned,former,guest,stranger];
  const body='@SPACE name '+people.map(p=>'@'+p.credentials.username).join(' ');
  const mentionIds=[...people,missing,groupOnly].map(p=>p.user.id);
  const keep={userId:groupOnly.user.id,username:'Space Name'};
  const events=async(messageId:string)=> (await db.query(
    "SELECT room_id,user_id,payload FROM domain_events WHERE type='message.mentioned' AND payload->>'messageId'=$1",[messageId])).rows;
  for(const group of [false,true]) {
    const other=group?banned:guest;
    const mentions=[keep,{userId:other.user.id,username:other.credentials.username}];
    const clientMessageId=crypto.randomUUID();
    const send=async(ids:string[])=>{
      const payload={body,mentionIds:ids,clientMessageId};
      return group?(await api.post(gurl(id,'/messages')).set(owner.auth).send(payload)).body:
        host.emitWithAck('chat:send',{roomId,sessionId,...payload});
    };
    for(const bad of [[...mentionIds,mentionIds[0]],Array.from({length:11},()=>crypto.randomUUID())])
      expect((await send(bad)).code).toBe('INVALID_INPUT');
    const live=waitFor(host,group?'group:message':'chat:new');
    const result=await send([...mentionIds,...Array.from({length:10-mentionIds.length},()=>crypto.randomUUID())]);
    const message=group?result.message:result.data;
    expect(message.mentions).toHaveLength(2);
    expect(message.mentions).toEqual(expect.arrayContaining(mentions));
    expect(group?(await live).message:await live).toEqual(message);
    const retry=await send([]);
    expect(group?retry.message:retry.data).toEqual(message);
    const rows=await events(message.id);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining(mentions.map(m=>({room_id:group?null:roomId,user_id:m.userId,payload:{messageId:message.id}}))));
    const history=async()=> (await api.get((group?gurl(id):path)+'/messages').set(owner.auth).expect(200)).body.messages;
    expect((await history())[0].mentions).toEqual(message.mentions);
    if(!group) {
      expect((await snapshot()).messages[0].mentions).toEqual(message.mentions);
      expect((await join()).body.messages[0].mentions).toEqual(message.mentions);
    }
  }
  await api.delete('/api/users/me').set(groupOnly.auth).send({password:'password'}).expect(200);
  for(const url of [gurl(id),path]) expect((await api.get(url+'/messages').set(owner.auth)).body.messages[0].mentions).toHaveLength(1);
});

test('one batched read for 2 and 50 and rollback on event failure',async()=>{
  const owner=await register(),{id}=await createGroup(owner), peer=await addMember(id,owner);
  const url=gurl(id,'/messages');
  const count=async(n:number)=>{
    await db.query(`WITH inserted AS (INSERT INTO room_messages(group_id,sender_user_id,body)
      SELECT $1,$2,'x' FROM generate_series(1,$3) RETURNING id)
      INSERT INTO message_mentions SELECT id,$4 FROM inserted`,[id,owner.user.id,n,peer.user.id]);
    const spy=vi.spyOn(pg.Client.prototype,'query');
    try {
      const page=(await api.get(url).set(owner.auth).expect(200)).body.messages;
      expect(page).toHaveLength(n===2?2:50);
      for(const row of page) expect(row.mentions).toEqual([{userId:peer.user.id,username:peer.credentials.username}]);
      return spy.mock.calls.filter(c=>/message_mentions|user_profiles|room_messages/i.test(String((c as unknown[])[0]))).length;
    } finally { spy.mockRestore(); }
  };
  const small=await count(2);
  expect(small).toBeGreaterThan(0);
  expect(await count(48)).toBe(small);
  await db.query(`ALTER TABLE domain_events ADD CONSTRAINT refuse034 CHECK (type <> 'message.mentioned' OR user_id <> '${peer.user.id}') NOT VALID`);
  try {
    await api.post(url).set(owner.auth).send({body:'@'+peer.credentials.username,mentionIds:[peer.user.id],clientMessageId:crypto.randomUUID()}).expect(500);
    expect((await db.query('SELECT id FROM room_messages WHERE group_id=$1',[id])).rows).toHaveLength(50);
    expect((await db.query("SELECT id FROM domain_events WHERE type='message.mentioned' AND user_id=$1",[peer.user.id])).rows).toEqual([]);
  } finally { await db.query('ALTER TABLE domain_events DROP CONSTRAINT refuse034'); }
});

test('failed room insert records no mention, questions cannot ping',async()=>{
  const owner=await register(),{id}=await createGroup(owner), peer=await addMember(id,owner);
  const roomId=(await api.post(gurl(id,'/room')).set(owner.auth).expect(201)).body.room.id;
  await api.post('/api/rooms/'+roomId+'/join').set(owner.auth).expect(200);
  const host=await connect(owner.token);
  const sessionId=(await host.emitWithAck('room:join',{roomId})).data.sessionId;
  await host.emitWithAck('room:phase:set',{roomId,sessionId,phase:'DISCUSSION'});
  const data={roomId,sessionId,body:'@'+peer.credentials.username,mentionIds:[peer.user.id]};
  await host.emitWithAck('question:ask',{...data,isAnonymous:true});
  await db.query(`ALTER TABLE room_messages ADD CONSTRAINT refuse_room034 CHECK (room_id <> '${roomId}') NOT VALID`);
  try {
    expect((await host.emitWithAck('chat:send',data)).code).toBe('INTERNAL');
    expect((await db.query("SELECT id FROM domain_events WHERE type='message.mentioned' AND room_id=$1",[roomId])).rows).toEqual([]);
  } finally { await db.query('ALTER TABLE room_messages DROP CONSTRAINT refuse_room034'); }
});
