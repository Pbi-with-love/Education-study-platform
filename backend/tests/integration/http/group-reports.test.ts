import { test, expect } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

test('report permissions, copy, repeat, self exclusion and anonymous moderation', async () => {
  const owner = await register(), {id:groupId,name} = await createGroup(owner);
  const mod = await addMember(groupId,owner,'moderator'), member = await addMember(groupId,owner);
  const admin = await register(), stranger = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[admin.user.id]);
  const path = gurl(groupId,'/messages');
  const write = async (who:Account) => (await api.post(path).set(who.auth)
    .send({body:'copy',clientMessageId:crypto.randomUUID()}).expect(201)).body.message.id;
  const targetId = await write(owner);
  const input = {targetId,targetType:'message',reason:'why'};
  const report = (who:Account,extra={}) => api.post('/api/reports').set(who.auth).send({groupId,...input,...extra});
  for (const extra of [{roomId:crypto.randomUUID()},{groupId:undefined},{targetType:'question'}])
    await report(member,extra).expect(400);
  expect((await report(owner).expect(403)).body.code).toBe('INVALID_TARGET');
  expect((await report(member,{targetType:'user',targetId:member.user.id}).expect(403)).body.code).toBe('INVALID_TARGET');
  await report(stranger).expect(404);
  await report(member).expect(201,{ok:true});
  await report(member,{reason:'new'}).expect(200,{ok:true});
  await report(member,{targetType:'user',targetId:mod.user.id}).expect(201);
  const list = (who:Account) => api.get(gurl(groupId,'/reports')).set(who.auth);
  for (const who of [member,stranger,admin]) expect((await list(who).expect(403)).body.code).toBe('NOT_MODERATOR');
  await api.get(path).set(admin.auth).expect(404);
  const check = (body:object) => {
    for (const secret of [member.user.id,member.credentials.username,'reporter']) expect(JSON.stringify(body)).not.toContain(secret);
  };
  const mine = (await list(owner).expect(200)).body, theirs = (await list(mod).expect(200)).body;
  check(mine);
  check(theirs);
  expect(mine.reports).toMatchObject([{targetId:mod.user.id,content:null}]);
  expect(theirs.reports).toMatchObject([{targetId,content:'copy',reason:'why'}]);
  const reports = (await api.get('/api/admin/reports').set(admin.auth).expect(200)).body.reports
    .filter((r:{group?:{id:string}})=>r.group?.id===groupId);
  check(reports);
  expect(reports).toHaveLength(2);
  const row = reports.find((r:{targetId:string})=>r.targetId===targetId);
  expect(row).toMatchObject({room:null,group:{id:groupId,name},contentState:'visible'});
  const socket = await connect(mod.token), events:unknown[] = [];
  socket.on('group:message:deleted',e=>events.push(e));
  const deleted = waitFor(socket,'group:message:deleted');
  for (const hidden of [true,false]) {
    const res = await api.put('/api/admin/reports/'+row.id+'/content').set(admin.auth).send({hidden,reason:'x'}).expect(200);
    check(res.body);
    expect(res.body.report.contentState).toBe(hidden?'hidden':'visible');
    if (hidden) await deleted;
    expect((await api.get(path).set(owner.auth)).body.messages).toHaveLength(hidden?0:1);
  }
  await socket.emitWithAck('room:leave',{});
  expect(events).toEqual([{groupId,messageId:targetId}]);
  await api.delete(path+'/'+targetId).set(owner.auth).expect(200);
  expect((await list(mod)).body).toEqual(theirs);
  await api.post(gurl(groupId,'/leave')).set(member.auth).expect(200);
  await report(member).expect(404);
  await list(member).expect(403);
});

test('ten reports per caller including repeats',async()=>{
  const owner=await register(),{id:groupId}=await createGroup(owner),member=await addMember(groupId,owner);
  const post=()=>api.post('/api/reports').set(member.auth).send({groupId,targetType:'user',targetId:owner.user.id,reason:'x'});
  for(let i=0;i<10;i++) await post().expect(i?200:201);
  expect((await post().expect(429)).body.code).toBe('RATE_LIMITED');
});
