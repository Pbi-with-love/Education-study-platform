import { expect, test } from 'vitest';
import type { Buddies } from '@nexus/contracts';
import { api, db, register, iso } from '../../helpers/fixtures.ts';
import { group, room } from '../../helpers/notes.ts';
import type { Account } from '../../helpers/groups.ts';

const path='/api/social/buddies';
const toggle=(a:Account,on:boolean)=>api.put(path).set(a.auth).send({on}).expect(200,{ok:true,on});
const share=(a:Account,goals:boolean)=>api.put('/api/social/sharing').set(a.auth).send({goals}).expect(200);
async function pair(){
  const a=await register(),b=await register();
  const [x,y,z]=(await db.query(`INSERT INTO topics(slug,name) SELECT gen_random_uuid(),n
    FROM unnest(ARRAY['shared','another','hidden']) n RETURNING id,name`)).rows;
  for(const who of [a,b]){
    await toggle(who,true);
    await share(who,true);
    await db.query(`UPDATE user_profiles SET topic_ids=$2,study_level='advanced',timezone=$3,
      suggest_since=clock_timestamp()-interval '40 days' WHERE user_id=$1`,
    [who.user.id,who===a?[x.id,y.id]:[x.id,y.id,z.id],who===a?'Asia/Tokyo':'Pacific/Honolulu']);
  }
  async function read(who=a):Promise<Buddies>{
    const {body}=await api.get(path).set(who.auth).expect(200);
    const list:Buddies=body.buddies;
    expect(body).toEqual({ok:true,buddies:{on:expect.any(Boolean),reason:list.reason,nextAt:iso,people:list.people}});
    const other=who===a?b:a;
    for(const entry of list.people){
      expect(entry).toEqual({person:{userId:other.user.id,username:other.user.username,displayName:'Ada',avatarUrl:other.user.avatarUrl},
        topics:expect.any(Array),level:entry.level,dayPart:entry.dayPart});
      for(const topic of entry.topics) expect([x,y,z]).toContainEqual(topic);
    }
    expect(JSON.stringify(list.people)).not.toMatch(/Asia|Honolulu|\d\d:\d\d|roomId|groupId|online|count|timeZone/);
    return list;
  }
  return {a,b,x,y,z,read};
}
const expire=(who:Account)=>db.query('UPDATE buddy_lists SET next_at=clock_timestamp() WHERE user_id=$1',[who.user.id]);
test.each(['off','off on','silent'])('%s hides both ways before and during a list',async mode=>{
  const {a,b,read}=await pair();
  const change=async()=>{
    if(mode==='silent') await share(b,false);
    else await toggle(b,false);
    if(mode==='off on') await toggle(b,true);
  };
  const initial=await read();
  expect(initial.people).toHaveLength(1);
  const own=await read(b);
  await change();
  expect(await read()).toEqual({...initial,people:[],reason:'none'});
  if(mode==='off on') expect(await read(b)).toEqual(own);
  else expect(await read(b)).toEqual({...own,on:mode==='silent',reason:mode==='off'?'off':'not_sharing',people:[]});
  await expire(a);
  expect((await read()).people).toHaveLength(mode==='off on'?1:0);
});
test('changed topics and level only shrink, even after restoring',async()=>{
  const {a,x,y,z,read}=await pair();
  const first=(await read()).people[0];
  expect(first).toMatchObject({topics:[x,y],level:'advanced'});
  await db.query("UPDATE user_profiles SET topic_ids=$2,study_level='beginner' WHERE user_id=$1",[a.user.id,[x.id,z.id]]);
  const reduced={...first,topics:[x],level:null};
  expect((await read()).people).toEqual([reduced]);
  await db.query("UPDATE user_profiles SET topic_ids=$2,study_level='advanced' WHERE user_id=$1",[a.user.id,[x.id,y.id]]);
  expect((await read()).people).toEqual([reduced]);
});
for(const timing of ['before','during']) for(const direction of ['out','in'])
  test.each(['message','question','user','anonymous','null'])(timing+' '+direction+' report %s',async kind=>{
    const {a,b,read}=await pair(),r=await room(a);
    const both=()=>Promise.all([read(a),read(b)]);
    const before=timing==='during'?await both():null;
    const [sender,target]=direction==='out'?[a,b]:[b,a];
    await db.query(`INSERT INTO reports(room_id,reporter_user_id,reported_user_id,target_type,target_id,reason,is_anonymous)
      VALUES($1,$2,$3,$4,$5,'secret',$6)`,[r.id,sender.user.id,kind==='null'?null:target.user.id,
      kind==='anonymous'?'question':kind==='null'?'message':kind,kind==='user'?target.user.id:crypto.randomUUID(),kind==='anonymous']);
    const after=await both();
    for(const [i,result] of after.entries()){
      if(before) expect(before[i].people).toHaveLength(1);
      if(kind==='anonymous'||kind==='null'){
        expect(result.people).toHaveLength(1);
        if(before) expect(result).toEqual(before[i]);
      }else expect(result).toEqual({on:true,people:[],reason:'none',nextAt:before?.[i].nextAt??iso});
    }
  });

async function stays(who:Account,roomId:string,days:number[],at:string,minutes=10,running?:string){
  await db.query(`WITH times AS (SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Tokyo')::date-d+$4::time)
    AT TIME ZONE 'Asia/Tokyo' AS t FROM unnest($3::int[]) d),
    ended AS (INSERT INTO room_sessions(room_id,started_at,ended_at)
      SELECT $2,t,t+interval '1 hour' FROM times WHERE $6::uuid IS NULL RETURNING id,started_at)
    INSERT INTO session_participants(user_id,session_id,joined_at,left_at)
    SELECT $1,coalesce($6,e.id),t,t+$5::int*interval '1 minute' FROM times LEFT JOIN ended e ON e.started_at=t`,
  [who.user.id,roomId,days,at,minutes,running]);
}
test.each(['three','two','short','reader since','their since','old','night','different','no zone',
  'private','group','running'])('day privacy %s',async mode=>{
  const {a,b,read,x,y}=await pair();
  const r=await room(a,mode==='private'?'private':'public');
  const g=mode==='group'?await group():null;
  const id=g?.roomId??r.id,days=mode==='old'?[31,32,33]:[3,4,5];
  if(mode==='no zone') await db.query('UPDATE user_profiles SET timezone=NULL WHERE user_id=$1',[a.user.id]);
  if(mode.endsWith('since')) await db.query("UPDATE user_profiles SET suggest_since=clock_timestamp()-interval '1 day' WHERE user_id=$1",
    [mode==='reader since'?a.user.id:b.user.id]);
  const start=mode==='night'?'23:40':'11:56';
  await stays(a,id,days,start,10,mode==='running'?r.sessionId:undefined);
  await stays(b,id,mode==='two'?[3,4]:days,mode==='different'?'17:00':start,mode==='short'?9:10,mode==='running'?r.sessionId:undefined);
  if(mode==='night') await stays(b,id,[2,3,4],'00:15');
  const list=await read();
  expect(list.people).toHaveLength(1);
  expect(list.people[0]).toMatchObject({topics:[x,y],level:'advanced',dayPart:mode==='three'?'afternoon':mode==='night'?'night':null});
  for(const secret of [r.id,r.sessionId,id,g?.id,'hidden']) if(secret) expect(JSON.stringify(list)).not.toContain(secret);
  if(mode==='night'){
    await db.query('DELETE FROM session_participants WHERE user_id=$1 AND joined_at=(SELECT min(joined_at) FROM session_participants WHERE user_id=$1)',[b.user.id]);
    await db.query("DELETE FROM session_participants WHERE user_id=$1 AND (joined_at AT TIME ZONE 'Asia/Tokyo')::time='00:15' AND joined_at=(SELECT min(joined_at) FROM session_participants WHERE user_id=$1)",[b.user.id]);
    expect(await read()).toEqual(list);
    await expire(a);
    expect((await read()).people[0].dayPart).toBeNull();
  }
});
