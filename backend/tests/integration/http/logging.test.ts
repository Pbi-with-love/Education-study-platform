import { expect, test, vi } from 'vitest';
import { logs } from '../../helpers/boot.ts';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

test('request id, patterns, refusals, CORS and unmatched', async () => {
  const who = await register();
  for (const [path,status,route,code] of [
    ['/api/users/me/export',401,'unmatched','UNAUTHENTICATED'],
    ['/api/rooms/missing-secret/preview?inviteCode=private',404,'/api/rooms/:slugOrId/preview','ROOM_NOT_FOUND'],
    ['/unknown-secret',404,'unmatched',undefined],
  ] as const) {
    const response = await api.get(path).set(status===401 ? {} : who.auth).set('X-Request-Id','client-id').expect(status);
    const id = response.headers['x-request-id'];
    expect(id).toBeTruthy();
    expect(id).not.toBe('client-id');
    expect(response.headers['access-control-expose-headers']).toMatch(/x-request-id/i);
    const matches = logs().filter(l => l.reqId===id);
    expect(matches).toMatchObject([{ method:'GET', status, route, ms:expect.any(Number), ...(code ? { code } : {}) }]);
    if (code==='ROOM_NOT_FOUND') expect(matches[0].userId).toBe(who.user.id);
    expect(JSON.stringify(matches)).not.toMatch(/secret|private|client-id/);
  }
});

test('database failures share request and event ids without detail', async () => {
  const who = await register(), creator = await register(), room = await createRoom(who);
  const tab = await connect(who.token), roomId = room.id;
  await tab.emitWithAck('room:join',{ roomId });
  await tab.emitWithAck('room:phase:set',{ roomId, phase:'DISCUSSION' });
  await db.query(`CREATE FUNCTION refuse026b() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'secret026b' USING DETAIL='detail026b'; END $$;
    CREATE TRIGGER refuse026b BEFORE INSERT ON room_messages FOR EACH ROW EXECUTE FUNCTION refuse026b();
    CREATE TRIGGER refuse026b BEFORE INSERT ON study_rooms FOR EACH ROW EXECUTE FUNCTION refuse026b()`);
  try {
    const offset = logs().length;
    const response = await api.post('/api/rooms').set(creator.auth).send({ title:'secret026b' }).expect(500);
    expect(await tab.emitWithAck('chat:send',{roomId,sessionId:room.activeSessionId,body:'secret026b'})).toMatchObject({code:'INTERNAL'});
    const lines = logs().slice(offset);
    const err = { code:'P0001', stack:expect.any(String) };
    expect(lines).toMatchObject([{level:50,reqId:response.headers['x-request-id'],err},
      {level:50,event:'chat:send',eventId:expect.any(String),err}]);
    expect(JSON.stringify(lines)).not.toMatch(/secret026b|detail026b/);
    const closed = new Promise(resolve => tab.once("disconnect", resolve));
    tab.disconnect();
    await closed;
    await vi.waitFor(() => expect(logs().some(line => line.event === "disconnect")).toBe(true));
  } finally { await db.query('DROP FUNCTION refuse026b() CASCADE'); }
});

test('private values absent throughout auth, invite, join, chat, question, goal, report and logout', async () => {
  const offset = logs().length;
  const secret = () => crypto.randomUUID().replaceAll('-','');
  const [title,password,wrong,body,question,goal,reason] = Array.from({length:7},secret);
  const email = secret()+'@example.test';
  const registration = await api.post('/api/auth/register').send({ email,password,username:'u'+secret().slice(0,8) }).expect(201);
  const token = registration.body.accessToken, cookie = registration.headers['set-cookie'][0].split(';')[0];
  const auth = { Authorization:'Bearer '+token };
  await api.post('/api/auth/login').send({email,password:wrong}).expect(401);
  const room = (await api.post('/api/rooms').set(auth).send({title,visibility:'private'}).expect(201)).body.room;
  const roomId = room.id;
  const code = (await api.post('/api/rooms/'+roomId+'/invites').set(auth).expect(201)).body.invite.code;
  const member = await register();
  await api.post('/api/rooms/'+roomId+'/join').set(member.auth).send({inviteCode:code}).expect(200);
  const tab = await connect(token), socketId = tab.id;
  const send = async (event:string,data={}) => {
    const result = await tab.emitWithAck(event,{roomId,sessionId:room.activeSessionId,...data});
    expect(result.ok,event).toBe(true);
    return result.data;
  };
  await send('room:join');
  await send('room:phase:set',{phase:'DISCUSSION'});
  const message = await send('chat:send',{body});
  const update = waitFor<{question:{id:string}}>(tab,'question:updated');
  await send('question:ask',{body:question,isAnonymous:true});
  await send('chat:send',{body,questionId:(await update).question.id});
  await send('goal:set',{goals:[{text:goal}]});
  await api.post('/api/reports').set(member.auth).send({roomId,targetType:'message',targetId:message.id,reason}).expect(201);
  const refresh = await api.post('/api/auth/refresh').set('Cookie',cookie).expect(200);
  const next = refresh.headers['set-cookie'][0].split(';')[0];
  await api.post('/api/auth/logout').set('Cookie',next).expect(200);
  tab.disconnect();
  const events = () => logs().slice(offset).filter(l=>l.event);
  await vi.waitFor(()=>expect(events().at(-1)?.event).toBe('disconnect'));
  expect(events().map(l=>l.event)).toEqual(['connect','room:join','room:phase:set','chat:send','question:ask','chat:send','goal:set','disconnect']);
  expect(new Set(events().map(l=>l.eventId)).size).toBe(8);
  events().forEach((line,i)=>{
    expect(line).toMatchObject({eventId:expect.any(String),ms:expect.any(Number),ok:true});
    if (i===4 || i===5) {
      expect(line).not.toHaveProperty('userId');
      expect(line).not.toHaveProperty('socketId');
    } else expect(line).toMatchObject({userId:registration.body.user.id,socketId});
    if (i>0 && i<7) expect(line.roomId).toBe(roomId);
  });
  const text = JSON.stringify(logs().slice(offset));
  for (const value of [email,password,wrong,title,room.slug,code,body,question,goal,reason,token,cookie.split('=')[1],next.split('=')[1],refresh.body.accessToken])
    expect(text.includes(value)).toBe(false);
});

test('600 arrivals give one cap line', async () => {
  const tab = await connect((await register()).token);
  const offset = logs().length;
  await Promise.all(Array.from({length:600},()=>tab.emitWithAck('room:leave',{})));
  const lines = logs().slice(offset).filter(l=>l.event==='room:leave');
  expect(lines).toHaveLength(501);
  expect(lines.filter(l=>l.code==='RATE_LIMITED')).toHaveLength(1);
});
