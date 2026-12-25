import { expect, test, vi } from 'vitest';
import pg from 'pg';
import { api, db, register, createRoom, iso } from '../../helpers/fixtures.ts';
import { logs, runJob } from '../../helpers/boot.ts';
import { connect } from '../../helpers/socket.ts';
import { createGroup, type Account } from '../../helpers/groups.ts';

const path='/api/social/ranking';
const put=(a:Account,on:boolean)=>api.put(path).set(a.auth).send({on}).expect(200,{ok:true,on});
const get=(a:Account)=>api.get(path).set(a.auth).expect(200);
const ranking=async(a:Account)=>(await get(a)).body.ranking;
const follow=(a:Account,b:Account)=>api.put('/api/social/following/'+b.user.id).set(a.auth).expect(200);
const exported=async(a:Account)=>(await api.get('/api/users/me/export').set(a.auth).expect(200)).body.social;
const weekStart=()=> {
  const d=new Date();
  d.setUTCHours(0,0,0,0);
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return d;
};
async function study(a:Account,minutes:number,running=false){
  const room=await createRoom(a),s=room.activeSessionId;
  const end=weekStart(),start=new Date(+end-minutes*60000);
  await db.query('UPDATE friend_ranking SET since=$2 WHERE user_id=$1',[a.user.id,new Date(+start-1000)]);
  await db.query('UPDATE room_sessions SET started_at=$2,ended_at=$3 WHERE id=$1',[s,start,running?null:end]);
  await db.query('DELETE FROM session_participants WHERE session_id=$1',[s]);
  await db.query(`INSERT INTO session_participants(session_id,user_id,joined_at,last_seen_at,left_at)
    VALUES($1,$2,$3,$4,$4)`,[s,a.user.id,start,end]);
  const cycle=(await db.query(`INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,ended_at,sync_status)
    VALUES($1,$2,'focus',25,$3,$4,'completed') RETURNING id`,[room.id,s,start,end])).rows[0].id;
  await db.query('INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) VALUES($1,$2,$3)',[cycle,start,end]);
  return room;
}
async function pair(){
  const a=await register(),b=await register();
  for(const who of [a,b]){
    await put(who,true);
    await api.put('/api/social/sharing').set(who.auth).send({notes:true}).expect(200);
  }
  await follow(a,b);
  await follow(b,a);
  return {a,b};
}

test('401 on both routes and 400 on malformed switches',async()=>{
  await api.get(path).expect(401);
  await api.put(path).send({on:true}).expect(401);
  const a=await register();
  for(const body of [{},{on:1},{on:true,extra:true}])
    expect((await api.put(path).set(a.auth).send(body).expect(400)).body.code).toBe('INVALID_INPUT');
});

test('off reader, independent switches, repeated on, export, off and restart',async()=>{
  const {a,b}=await pair();
  await study(a,5);
  await study(b,10);
  const original=await exported(b);
  expect(original.ranking).toEqual(iso);
  await put(b,true);
  expect(await exported(b)).toEqual(original);
  await api.put('/api/social/sharing').set(b.auth).send({notes:false}).expect(200);
  expect((await ranking(a)).top).toMatchObject([{minutes:10}]);
  await put(b,false);
  const week={startsAt:weekStart().toISOString(),endsAt:new Date(+weekStart()+604800000).toISOString()};
  expect((await get(b)).body).toEqual({ok:true,ranking:{week,on:false,me:null,top:[]}});
  expect((await exported(b)).ranking).toBeNull();
  const alone=(await get(a)).text;
  expect((await ranking(a)).top).toEqual([]);
  await put(b,true);
  expect((await ranking(b)).me).toEqual({minutes:0,place:null});
  expect((await exported(b)).sharing).toEqual([]);
  await put(b,false);
  await api.delete('/api/social/following/'+a.user.id).set(b.auth).expect(200);
  expect((await get(a)).text).toBe(alone);
});

test('live to ended, identical private and public bytes, group only, zones and logs',async()=>{
  const {a,b}=await pair();
  await study(a,5);
  const before=(await get(a)).text;
  const room=await study(b,15,true);
  expect((await get(a)).text).toBe(before);
  expect((await ranking(b)).me.minutes).toBe(0);
  await db.query('UPDATE room_sessions SET ended_at=$2 WHERE id=$1',[room.activeSessionId,weekStart()]);
  const group=await createGroup(b);
  const offset=logs().length;
  const both=async()=>[(await get(a)).text,(await get(b)).text];
  const bodies=await both();
  const person={userId:b.user.id,username:b.user.username,displayName:'Ada',avatarUrl:expect.any(String)};
  for(const [i,text] of bodies.entries()){
    const week={startsAt:weekStart().toISOString(),endsAt:new Date(+weekStart()+604800000).toISOString()};
    expect(JSON.parse(text)).toEqual({ok:true,ranking:{on:true,week,
      me:i?{minutes:15,place:1}:{minutes:5,place:null},top:[{person,isMe:!!i,minutes:15,place:1}]}});
  }
  await db.query("UPDATE study_rooms SET visibility='private' WHERE id=$1",[room.id]);
  expect(await both()).toEqual(bodies);
  await db.query("UPDATE user_profiles SET timezone='Pacific/Honolulu' WHERE user_id=ANY($1)",[[a.user.id,b.user.id]]);
  expect(await both()).toEqual(bodies);
  await db.query('UPDATE study_rooms SET group_id=$2 WHERE id=$1',[room.id,group.id]);
  expect(await both()).toEqual(bodies);
  for(const secret of [room.id,room.title,room.activeSessionId,group.id,'public','private','unlisted','group'])
    expect(bodies.join('')+JSON.stringify(logs().slice(offset))).not.toContain(secret);
});

test.each(['following','followers','delete'])('%s either side ends comparison',async action=>{
  for(const reverse of [false,true]){
    const {a,b}=await pair();
    await study(a,10);
    await study(b,10);
    const [actor,target]=reverse?[b,a]:[a,b];
    expect((await ranking(target)).top).toHaveLength(2);
    if(action==='delete'){
      await api.delete('/api/users/me').set(actor.auth).send({password:'password'}).expect(200);
      expect((await db.query('SELECT 1 FROM friend_ranking WHERE user_id=$1',[actor.user.id])).rowCount).toBe(0);
    }else{
      await api.delete('/api/social/'+action+'/'+target.user.id).set(actor.auth).expect(200);
      expect((await ranking(actor)).top).toEqual([]);
    }
    expect((await ranking(target)).top).toEqual([]);
  }
});

test('suspended friend disappears and suspended reader cannot read or write',async()=>{
  const {a,b}=await pair();
  await study(a,10);
  await study(b,10);
  expect((await ranking(a)).top).toHaveLength(2);
  await db.query("UPDATE users SET status='suspended' WHERE id=$1",[b.user.id]);
  expect((await ranking(a)).top).toEqual([]);
  await api.get(path).set(b.auth).expect(403);
  await api.put(path).set(b.auth).send({on:false}).expect(403);
});

test('switch rechecks suspension after a user lock wait',async()=>{
  const a=await register(),lock=await db.connect();
  try{
    await lock.query('BEGIN');
    await lock.query("UPDATE users SET status='suspended' WHERE id=$1",[a.user.id]);
    const pending=api.put(path).set(a.auth).send({on:true}).then(r=>r.status);
    await vi.waitFor(async()=>expect((await db.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'")).rowCount).toBeGreaterThan(0));
    await lock.query('COMMIT');
    expect(await pending).toBe(403);
    expect((await db.query('SELECT 1 FROM friend_ranking WHERE user_id=$1',[a.user.id])).rowCount).toBe(0);
  }finally{await lock.query('ROLLBACK');lock.release();}
});

test('new UTC week starts empty',async()=>{
  const a=await register();
  await put(a,true);
  try{
    vi.setSystemTime(new Date('2025-03-09T23:59:59Z'));
    await study(a,10);
    expect((await ranking(a)).me.minutes).toBe(10);
    vi.setSystemTime(new Date('2025-03-10T00:00:00Z'));
    expect(await ranking(a)).toEqual({on:true,week:{startsAt:'2025-03-10T00:00:00.000Z',endsAt:'2025-03-17T00:00:00.000Z'},
      me:{minutes:0,place:null},top:[]});
  }finally{vi.useRealTimers();}
});

test('same query count for 2 and 20 friends',async()=>{
  const a=await register();
  await put(a,true);
  const room=await study(a,10);
  async function measure(n:number){
    const ids=(await db.query(`WITH u AS (INSERT INTO users(email) SELECT gen_random_uuid()||'@test.invalid'
      FROM generate_series(1,$1) RETURNING id)
      INSERT INTO user_profiles(user_id,username,display_name) SELECT id,id::text,'Friend' FROM u RETURNING user_id`,[n])).rows.map(r=>r.user_id);
    await db.query(`INSERT INTO user_follows(follower_user_id,followed_user_id)
      SELECT $1::uuid,id FROM unnest($2::uuid[]) id UNION ALL SELECT id,$1 FROM unnest($2::uuid[]) id`,[a.user.id,ids]);
    await db.query('INSERT INTO friend_ranking SELECT unnest($2::uuid[]),since FROM friend_ranking WHERE user_id=$1',[a.user.id,ids]);
    await db.query(`INSERT INTO session_participants(session_id,user_id,joined_at,last_seen_at,left_at)
      SELECT session_id,unnest($2::uuid[]),joined_at,last_seen_at,left_at FROM session_participants
      WHERE session_id=$1 AND user_id=$3`,[room.activeSessionId,ids,a.user.id]);
    const spy=vi.spyOn(pg.Client.prototype,'query');
    try{
      expect((await ranking(a)).top).toHaveLength(n===2?3:21);
      return spy.mock.calls.length;
    }finally{spy.mockRestore();}
  }
  const small=await measure(2);
  expect(small).toBeGreaterThan(0);
  expect(await measure(18)).toBe(small);
});

test('default off, concurrent on preserves consent, no rewards or events',async()=>{
  const a=await register();
  expect(await ranking(a)).toMatchObject({on:false,me:null,top:[]});
  await Promise.all([put(a,true),put(a,true)]);
  const since=(await exported(a)).ranking;
  expect(since).toEqual(iso);
  await Promise.all([put(a,true),put(a,true)]);
  expect((await exported(a)).ranking).toBe(since);
  const {a:reader,b}=await pair();
  await study(reader,20);
  await study(b,10);
  const state=async()=> (await db.query(`SELECT
    (SELECT count(*) FROM domain_events) AS events,
    (SELECT count(*) FROM activity_feed) AS feed,
    (SELECT count(*) FROM notifications) AS notifications,
    (SELECT count(*) FROM user_achievements) AS achievements,
    (SELECT to_jsonb(p) FROM user_profiles p WHERE user_id=$1) AS profile`,[reader.user.id])).rows;
  const before=await state();
  expect((await ranking(reader)).me.place).toBe(1);
  expect(await state()).toEqual(before);
});

test('a real timer in a joined room gives both friends their exact minutes once the session ended',async()=>{
  const {a,b}=await pair();
  const room=await createRoom(a),ids={roomId:room.id,sessionId:room.activeSessionId};
  await api.post('/api/rooms/'+room.id+'/join').set(b.auth).expect(200);
  const [host,guest]=await Promise.all([connect(a.token),connect(b.token)]);
  for(const socket of [host,guest])
    expect(await socket.timeout(5000).emitWithAck('room:join',ids)).toMatchObject({ok:true});
  expect(await host.timeout(5000).emitWithAck('pomodoro:start',{...ids,durationMinutes:1.25})).toEqual({ok:true});
  // Move the whole flow back until the 75 second timer is 10 seconds overdue.
  await db.query(`WITH d AS (
      SELECT ends_at-clock_timestamp()+interval '10 seconds' AS d FROM pomodoro_cycles WHERE session_id=$1
    ), since AS (
      UPDATE friend_ranking SET since=since-d FROM d WHERE user_id=ANY($2)
    ), stays AS (
      UPDATE session_participants SET joined_at=joined_at-d,last_seen_at=clock_timestamp() FROM d WHERE session_id=$1
    ), run AS (
      UPDATE room_sessions SET started_at=started_at-d FROM d WHERE id=$1
    ), parts AS (
      UPDATE pomodoro_segments SET started_at=started_at-d FROM d
      WHERE cycle_id IN (SELECT id FROM pomodoro_cycles WHERE session_id=$1)
    )
    UPDATE pomodoro_cycles SET started_at=started_at-d,ends_at=ends_at-d FROM d WHERE session_id=$1`,
    [ids.sessionId,[a.user.id,b.user.id]]);
  await runJob('timer');
  expect((await ranking(a)).me).toEqual({minutes:0,place:null});
  await api.post('/api/rooms/'+room.id+'/close').set(a.auth).expect(200);
  for(const who of [a,b]){
    const body=await ranking(who);
    expect(body.me).toEqual({minutes:1,place:1});
    expect(body.top).toMatchObject([{minutes:1,place:1},{minutes:1,place:1}]);
  }
});
