import { test, expect } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

test('only register login refresh and me disclose system role during hosting, joining and chat', async () => {
  const who = await register(), other = await register();
  expect(who.user.role).toBe('user');
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[who.user.id]);
  for (const response of [await api.post('/api/auth/login').send(who.credentials),
    await api.post('/api/auth/refresh').set('Cookie',who.res.headers['set-cookie'][0].split(';')[0]),
    await api.get('/api/auth/me').set(who.auth)]) expect(response.body.user.role).toBe('admin');
  const outputs: unknown[] = [];
  for (const [owner,member] of [[who,other],[other,who]]) {
    const room = await createRoom(owner), path = '/api/rooms/'+room.id;
    outputs.push(room,(await api.post(path+'/join').set(member.auth).expect(200)).body);
    const a = await connect(who.token), b = await connect(other.token);
    const ids = {roomId:room.id,sessionId:room.activeSessionId};
    for (const tab of [b,a]) {
      tab.onAny((event,data)=>outputs.push([event,data]));
      const joined = await tab.emitWithAck('room:join',ids);
      outputs.push(joined);
      expect(joined).toMatchObject({ ok: true });
    }
    await (owner===who?a:b).emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
    const sent = waitFor(b,'chat:new');
    expect((await a.emitWithAck('chat:send',{...ids,body:'test'})).ok).toBe(true);
    outputs.push(await sent);
    await api.patch(path+'/members/'+member.user.id).set(owner.auth).send({role:'moderator'}).expect(200);
    for (const url of [path+'/access','/api/users/profile','/api/rooms'])
      outputs.push((await api.get(url).set(owner.auth).expect(200)).body);
    for (const tab of [a,b]) expect(await tab.emitWithAck('room:leave',ids)).toEqual({ ok: true, data: { state: 'released' } });
  }
  expect(JSON.stringify(outputs)).not.toMatch(/"admin"|"role":"user"/);
});
