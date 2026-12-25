import { expect, test, vi } from 'vitest';
import { Socket } from 'socket.io';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { client, connect, setup, waitFor } from '../../helpers/socket.ts';
import { logs } from '../../helpers/boot.ts';

async function suspend(id:string,until:string|null=null) {
  const admin = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[admin.user.id]);
  await api.put('/api/admin/users/'+id+'/suspension').set(admin.auth).send({reason:'private',until}).expect(200);
}
const waiting = () => vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
  WHERE datname=current_database() AND wait_event_type='Lock' AND pid<>pg_backend_pid()`)).rowCount).toBeGreaterThan(0));
const open = async (id:string) => (await db.query('SELECT id FROM session_participants WHERE user_id=$1 AND left_at IS NULL',[id])).rows;

test('two host tabs, viewer and idle disconnected, ordinary departure and moderator control', async () => {
  const {account,host,ids,guest} = await setup();
  const id = account.user.id, {roomId} = ids;
  const mod = (await db.query("UPDATE room_members SET role='moderator' WHERE room_id=$1 AND user_id<>$2 RETURNING user_id",[roomId,id])).rows[0].user_id;
  const second = await connect(account.token), viewer = await connect(account.token), idle = await connect(account.token);
  const elsewhere = await createRoom(await register());
  await second.emitWithAck('room:join',ids);
  await viewer.emitWithAck('room:join',{roomId:elsewhere.id,lurk:true});
  const events:unknown[] = [];
  guest.onAny((event,payload)=>events.push([event,payload]));
  const tabs = [host,second,viewer,idle], socketIds = [host.id,second.id];
  const disconnected = Promise.all(tabs.map(tab=>waitFor(tab,'disconnect')));
  const left = waitFor(guest,'participant:left');
  const [departure] = await Promise.all([left,disconnected,suspend(id)]);
  expect(departure).toEqual({roomId,userId:id});
  await vi.waitFor(()=>expect(events).toContainEqual(['room:controller',{roomId,controllerUserId:mod}]));
  for (const socketId of socketIds) expect(events).toContainEqual(['room:user-left',{roomId,socketId}]);
  expect(JSON.stringify(events)).not.toMatch(/suspend|admin|private|member:removed/i);
  expect(await open(id)).toEqual([]);
  expect((await db.query('SELECT host_user_id,status FROM study_rooms WHERE id=$1',[roomId])).rows)
    .toEqual([{host_user_id:id,status:'active'}]);
  expect((await db.query('SELECT role,member_status FROM room_members WHERE room_id=$1 AND user_id=$2',[roomId,id])).rows)
    .toEqual([{role:'host',member_status:'active'}]);
  expect(await guest.emitWithAck('room:phase:set',{roomId,phase:'SOLUTION'})).toMatchObject({ok:true});
});

test('last stay ends session and handshake reports the exact date', async () => {
  const who = await register(), room = await createRoom(who), tab = await connect(who.token);
  await tab.emitWithAck('room:join',{roomId:room.id});
  const until = '2099-01-01T00:00:00.000Z';
  await suspend(who.user.id,until);
  expect((await db.query('SELECT ended_at FROM room_sessions WHERE id=$1',[room.activeSessionId])).rows[0].ended_at).toBeInstanceOf(Date);
  expect(await waitFor(client(who.token),'connect_error')).toMatchObject({message:'This account is suspended.',data:{code:'SUSPENDED',until}});
});

test('handshake in flight and previously authenticated socket both see suspension', async () => {
  const who = await register(), room = await createRoom(await register()), tab = await connect(who.token);
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('LOCK TABLE user_profiles IN ACCESS EXCLUSIVE MODE');
    const pending = client(who.token);
    const outcome = new Promise<unknown>(resolve=>{
      pending.once('connect_error',resolve);
      pending.once('connect',()=>resolve('connected'));
    });
    await waiting();
    await lock.query("UPDATE users SET status='suspended' WHERE id=$1",[who.user.id]);
    await lock.query('COMMIT');
    expect(await outcome).toMatchObject({data:{code:'SUSPENDED',until:null}});
    for (const lurk of [false,true]) expect(await tab.timeout(5000).emitWithAck('room:join',{roomId:room.id,lurk}))
      .toEqual({ok:false,code:'SUSPENDED',until:null,message:'This account is suspended.'});
  } finally { await lock.query('ROLLBACK'); lock.release(); }
});

test('join in flight cannot publish a snapshot or retain a stay', async () => {
  const who = await register(), room = await createRoom(who), tab = await connect(who.token);
  const original = Socket.prototype.join, seen = vi.fn();
  const spy = vi.spyOn(Socket.prototype,'join').mockImplementation(async function(this:Socket,rooms) {
    await original.call(this,rooms);
    if (rooms===room.id) await suspend(who.user.id);
  });
  try {
    tab.on('room:snapshot',seen);
    const gone = waitFor(tab,'disconnect');
    tab.emit('room:join',{roomId:room.id});
    await gone;
    expect(seen).not.toHaveBeenCalled();
    expect(await open(who.user.id)).toEqual([]);
  } finally { spy.mockRestore(); }
});

test('queued event behind a locked snapshot is discarded on suspension', async () => {
  const {account,host,guest,ids} = await setup(), socketId = host.id, seen = vi.fn();
  const lock = await db.connect();
  guest.on('participant:status',seen);
  try {
    await lock.query('BEGIN');
    await lock.query('LOCK TABLE questions IN ACCESS EXCLUSIVE MODE');
    host.emit('room:join',ids);
    host.emit('participant:status',{...ids,status:'coding'});
    await waiting();
    await suspend(account.user.id);
    await lock.query('COMMIT');
    await vi.waitFor(()=>expect(logs().some(line=>line.socketId===socketId && line.event==='disconnect')).toBe(true));
    await guest.emitWithAck('room:join',ids);
    expect(seen).not.toHaveBeenCalled();
    expect(logs().some(line=>line.socketId===socketId && line.event==='participant:status' && line.ok)).toBe(false);
  } finally { await lock.query('ROLLBACK'); lock.release(); }
});

test('ordinary disconnect preserves a queued message', async () => {
  const {host,guest,ids} = await setup();
  await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query('LOCK TABLE questions IN ACCESS EXCLUSIVE MODE');
    guest.emit('room:join',ids);
    guest.emit('chat:send',{...ids,body:'last words'});
    await waiting();
    const message = waitFor(host,'chat:new');
    guest.disconnect();
    await lock.query('COMMIT');
    expect(await message).toMatchObject({body:'last words'});
  } finally { await lock.query('ROLLBACK'); lock.release(); }
});

test('a refused handshake of a suspended account is logged, without personal data', async () => {
  const who = await register();
  await suspend(who.user.id);
  const start = logs().length;
  const refused = client(who.token);
  await waitFor(refused,'connect_error');
  const lines = logs().slice(start).filter(line => line.event === 'connect');
  expect(lines).toMatchObject([{ code: 'SUSPENDED', level: 30 }]);
  expect(Object.keys(lines[0]).sort()).toEqual(['code','event','eventId','level','ms','socketId','time']);
});
