import { expect, test, vi } from 'vitest';
import { Socket } from 'socket.io';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect, waitFor } from '../../helpers/socket.ts';

async function fixture() {
  const a = await register(), b = await register(), owner = await register();
  await db.query("UPDATE users SET role='admin' WHERE id IN ($1,$2)",[a.user.id,b.user.id]);
  const {id:roomId,activeSessionId:sessionId} = await createRoom(owner,undefined,{visibility:'private'});
  const host = await connect(owner.token);
  await host.emitWithAck('room:join',{roomId});
  await host.emitWithAck('room:phase:set',{roomId,phase:'DISCUSSION'});
  const reason = 'review';
  await api.post('/api/admin/rooms/'+roomId+'/entry').set(a.auth).send({reason}).expect(201);
  const revoke = () => api.patch('/api/admin/users/'+a.user.id).set(b.auth).send({role:'user',reason}).expect(200);
  return {a,owner,host,roomId,sessionId,revoke};
}

test('anonymous viewer count, reconnect and every write is read only', async () => {
  const {a,owner,host,roomId,sessionId} = await fixture(), ids = {roomId,sessionId};
  const inviteCode = (await api.post('/api/rooms/'+roomId+'/invites').set(owner.auth)).body.invite.code;
  const events:unknown[] = [], watcherLists = vi.fn();
  host.on('room:watchers', watcherLists);
  host.onAny((event,data)=>{ if (!['achievement:unlocked', 'room:watchers'].includes(event)) events.push([event,data]); });
  async function visit(token:string,code?:string) {
    const tab = await connect(token);
    const up = waitFor(host,'room:viewers');
    expect(await tab.emitWithAck('room:join',{roomId,lurk:true,inviteCode:code})).toMatchObject({ok:true,data:{isLurker:true}});
    expect(await up).toEqual({roomId,count:1});
    if (!code) {
      const room = {roomId}, questionId = crypto.randomUUID(), messageId = crypto.randomUUID();
      for (const [event,payload] of Object.entries({
        'goal:set':{goals:[{text:'a'}]},'goal:toggle':{goalId:questionId,done:true},'room:close':{},
        'room:phase:set':{phase:'SOLUTION'},'pomodoro:start':ids,'pomodoro:pause':{},'pomodoro:resume':{},'pomodoro:cancel':{},
        'participant:status':{status:'coding'},'participant:media':{isMicOn:true,isCameraOn:false},
        'participant:screen-share':{isScreenSharing:true},'question:ask':{body:'q',isAnonymous:true},
        'question:vote':{questionId,vote:true},'chat:send':{...ids,body:'hi'},'question:accept':{questionId,messageId},
        'message:delete':{messageId},'question:delete':{questionId},'reaction:send':{messageId,reaction:'🔥'},
        'reaction:remove':{messageId,reaction:'🔥'},
      })) expect(await tab.timeout(5000).emitWithAck(event,{...room,...payload}),event).toMatchObject({code:'READ_ONLY'});
    }
    const down = waitFor(host,'room:viewers'), changed = waitFor(host,'room:controller');
    expect(await tab.emitWithAck('room:leave',{roomId})).toEqual({ok:true});
    expect(await down).toEqual({roomId,count:0});
    await changed;
    tab.disconnect();
    if (code) expect(watcherLists).toHaveBeenCalledWith(expect.objectContaining({
      watchers: [expect.objectContaining({ displayName: 'Ada' })],
    }));
    else expect(watcherLists).not.toHaveBeenCalled();
    watcherLists.mockClear();
    return events.splice(0);
  }
  const ordinary = await visit((await register()).token,inviteCode);
  expect(JSON.stringify(ordinary)).not.toContain(a.user.id);
  expect(await visit(a.token)).toEqual(ordinary);
  expect(await visit(a.token)).toEqual(ordinary);
});

test.each([false,true])('revoke during join=%s disconnects, stops delivery and denies reconnect', async during => {
  const {a,host,roomId,revoke,sessionId} = await fixture(), tab = await connect(a.token);
  const original = Socket.prototype.join;
  const spy = vi.spyOn(Socket.prototype,'join').mockImplementation(async function(this:Socket,rooms) {
    await original.call(this,rooms);
    if (during && rooms===roomId) await revoke();
  });
  const seen = vi.fn(), snapshot = vi.fn();
  tab.on('chat:new',seen).on('room:snapshot',snapshot);
  try {
    const gone = waitFor(tab,'disconnect');
    if (during) tab.emit('room:join',{roomId,lurk:true});
    else {
      expect(await tab.emitWithAck('room:join',{roomId,lurk:true})).toMatchObject({ok:true});
      await revoke();
    }
    await gone;
    expect(snapshot).toHaveBeenCalledTimes(during ? 0 : 1);
    expect(await host.emitWithAck('chat:send',{roomId,sessionId,body:'later'})).toMatchObject({ok:true});
    const back = await connect(a.token);
    expect(await back.emitWithAck('room:join',{roomId,lurk:true})).toMatchObject({code:'INVITE_REQUIRED'});
    expect(seen).not.toHaveBeenCalled();
  } finally { spy.mockRestore(); }
});

test('revoke preserves own visible stay through reconnect', async () => {
  const {a,revoke} = await fixture(), room = await createRoom(a), roomId = room.id;
  const tab = await connect(a.token), observer = await connect((await register()).token), left = vi.fn();
  await tab.emitWithAck('room:join',{roomId});
  await observer.emitWithAck('room:join',{roomId,lurk:true});
  observer.on('participant:left',left);
  const gone = waitFor(tab,'disconnect');
  await revoke();
  await gone;
  const back = await connect(a.token);
  expect(await back.emitWithAck('room:join',{roomId})).toMatchObject({ok:true,data:{isLurker:false}});
  expect((await db.query('SELECT left_at FROM session_participants WHERE session_id=$1',[room.activeSessionId])).rows).toEqual([{left_at:null}]);
  expect(left).not.toHaveBeenCalled();
});

test('pass expires between admission and the socket recheck', async () => {
  const {a,roomId} = await fixture(), tab = await connect(a.token);
  const original = Socket.prototype.join;
  const spy = vi.spyOn(Socket.prototype,'join').mockImplementation(async function(this:Socket,rooms) {
    await original.call(this,rooms);
    if (rooms===roomId) await db.query('UPDATE admin_actions SET expires_at=clock_timestamp() WHERE target_id=$1',[roomId]);
  });
  try {
    expect(await tab.emitWithAck('room:join',{roomId,lurk:true})).toMatchObject({code:'INVITE_REQUIRED'});
    expect(await tab.emitWithAck('room:leave',{roomId})).toMatchObject({code:'NOT_IN_ROOM'});
  } finally { spy.mockRestore(); }
});


test('a preview lock preserves audited inspection and exempts it from ordinary watcher identities', async () => {
  const { a, host, roomId } = await fixture();
  const tab = await connect(a.token);
  const list = vi.fn(), ended = vi.fn();
  host.on('room:watchers', list);
  tab.on('room:watch-ended', ended);
  expect(await tab.emitWithAck('room:join', { roomId, lurk: true })).toMatchObject({ ok: true });
  const result = await host.timeout(5000).emitWithAck('room:preview:set', {
    roomId, enabled: false, requestId: crypto.randomUUID(),
  });
  expect(result).toMatchObject({ ok: true, data: { enabled: false } });
  expect(await tab.emitWithAck('room:join', { roomId, lurk: true })).toMatchObject({ ok: true });
  expect((await api.post('/api/rooms/' + roomId + '/join').set(a.auth).send({ silent: true })).status).toBe(200);
  expect(ended).not.toHaveBeenCalled();
  expect(list.mock.calls.every(([event]) => event.watchers.length === 0)).toBe(true);
});
