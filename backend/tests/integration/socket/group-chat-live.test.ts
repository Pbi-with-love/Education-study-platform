import { test, expect } from 'vitest';
import { setup, connect, waitFor } from '../../helpers/socket.ts';
import { api, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl } from '../../helpers/groups.ts';

test('two tabs each inside and outside, stranger and just removed, one send and delete, room isolated', async () => {
  const {account,host,ids} = await setup(false);
  const {id:groupId} = await createGroup(account), member = await addMember(groupId,account);
  const former = await addMember(groupId,account);
  const tabs = [host,await connect(account.token),await connect(member.token),await connect(member.token),
    await connect(former.token),await connect((await register()).token)];
  const logs = tabs.map(s => {
    const log: unknown[] = [];
    s.onAny((event,data)=>{ if (['chat:new','group:message','group:message:deleted'].includes(event)) log.push(data); });
    return log;
  });
  await api.delete(gurl(groupId,'/members/'+former.user.id)).set(account.auth).expect(200);
  const url = gurl(groupId,'/messages'), clientMessageId = crypto.randomUUID();
  const post = () => api.post(url).set(account.auth).send({clientMessageId,body:'one'});
  const results = await Promise.all([post(),post()]);
  expect(results.map(r=>r.status).sort()).toEqual([200,201]);
  const message = results[0].body.message;
  const done = tabs.slice(0,4).map(s=>waitFor(s,'group:message:deleted'));
  for (let i=0;i<2;i++) await api.delete(url+'/'+message.id).set(account.auth).expect(200);
  await Promise.all(done);
  await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
  const room = (await host.emitWithAck('chat:send',{...ids,body:'room'})).data;
  for (const socket of tabs) await socket.timeout(3000).emitWithAck('room:leave',{});
  const events = [{groupId,message,clientMessageId},{groupId,messageId:message.id}];
  expect(logs).toEqual([[...events,room],events,events,events,[],[]]);
});
