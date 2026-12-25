import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, db, register, iso } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';
import type { Buddies } from '@nexus/contracts';

const path='/api/social/buddies';
const read=async(a:Account):Promise<Buddies>=>{
  const {body}=await api.get(path).set(a.auth).expect(200);
  expect(body).toEqual({ok:true,buddies:expect.any(Object)});
  return body.buddies;
};
const toggle=(a:Account,on=true)=>api.put(path).set(a.auth).send({on}).expect(200,{ok:true,on});
const share=(a:Account)=>api.put('/api/social/sharing').set(a.auth).send({notes:true}).expect(200);
const due=(a:Account)=>db.query('UPDATE buddy_lists SET next_at=clock_timestamp() WHERE user_id=$1',[a.user.id]);
const topic=async()=> (await db.query("INSERT INTO topics(slug,name) VALUES(gen_random_uuid(),'Graphs') RETURNING id,name")).rows[0];
async function setup(ids:string[],level='advanced',a?:Account){
  const who=a??await register();
  await share(who);
  await toggle(who);
  await db.query("UPDATE user_profiles SET topic_ids=$2,study_level=$3,timezone='Asia/Tokyo' WHERE user_id=$1",
    [who.user.id,ids,level]);
  return who;
}
function deadline(next:string|null,days:number){
  expect(next).toEqual(iso);
  expect(Math.abs(Date.parse(next!)-Date.now()-days*86400000)).toBeLessThan(30000);
}
test('reason priority, switch timestamp and empty deadline',async()=>{
  const a=await register();
  const empty={on:true,people:[],nextAt:null};
  expect(await read(a)).toEqual({...empty,on:false,reason:'off'});
  await toggle(a);
  const since=async()=> (await db.query('SELECT suggest_since::text AS t FROM user_profiles WHERE user_id=$1',[a.user.id])).rows[0].t;
  const first=await since();
  expect(first).toBeTruthy();
  await toggle(a);
  expect(await since()).toBe(first);
  expect(await read(a)).toEqual({...empty,reason:'not_sharing'});
  await share(a);
  expect(await read(a)).toEqual({...empty,reason:'no_topics'});
  const t=await topic();
  await setup([t.id],'advanced',a);
  const none=await read(a);
  deadline(none.nextAt,1);
  expect(none).toEqual({...empty,reason:'none',nextAt:iso});
  await setup([t.id]);
  await toggle(a,false);
  expect(await since()).toBeNull();
  await toggle(a);
  expect(await read(a)).toEqual(none);
  await due(a);
  expect((await read(a)).people).toHaveLength(1);
});
test('racing first and expired requests, exact ranking and seven days',async()=>{
  const x=await topic(),y=await topic(),a=await setup([x.id,y.id]);
  const b=await setup([x.id],'beginner'),c=await setup([x.id,y.id]);
  await setup([crypto.randomUUID()]);
  const person=({user}:Account)=>({userId:user.id,username:user.username,displayName:'Ada',avatarUrl:user.avatarUrl});
  const race=async()=>{
    const [one,two]=await Promise.all([read(a),read(a)]);
    expect(one).toEqual(two);
    deadline(one.nextAt,7);
    return one;
  };
  const initial=await race();
  expect(initial).toEqual({on:true,reason:null,nextAt:iso,people:[
    {person:person(c),topics:[x,y],level:'advanced',dayPart:null},
    {person:person(b),topics:[x],level:null,dayPart:null},
  ]});
  await setup([x.id]);
  expect(await read(a)).toEqual(initial);
  await due(a);
  expect((await race()).people).toHaveLength(3);
});
test.each(['follow','remove','reverse remove','suspend','delete'])('%s excludes immediately and on rebuild',async action=>{
  const {id}=await topic(),a=await setup([id]),b=await setup([id]);
  expect((await read(a)).people).toHaveLength(1);
  if(action==='follow') await api.put('/api/social/following/'+b.user.id).set(a.auth).expect(200);
  if(action==='remove'||action==='reverse remove'){
    const [from,to]=action==='remove'?[a,b]:[b,a];
    await api.delete('/api/social/followers/'+to.user.id).set(from.auth).expect(200);
    expect((await read(b)).reason).toBe('none');
  }
  if(action==='suspend') await db.query("UPDATE users SET status='suspended' WHERE id=$1",[b.user.id]);
  if(action==='delete') await api.delete('/api/users/me').set(b.auth).send({password:'password'}).expect(200);
  expect((await read(a)).reason).toBe('none');
  await due(a);
  expect((await read(a)).reason).toBe('none');
});
test('dismiss repeated, missing, stranger and self, no refill, permanent one way, follow allowed',async()=>{
  const {id}=await topic(),a=await setup([id]),b=await setup([id]);
  const before=await read(b),list=await read(a),c=await setup([id]);
  for(const target of [a.user.id,crypto.randomUUID(),c.user.id,b.user.id,b.user.id])
    await api.delete(path+'/'+target).set(a.auth).expect(200,{ok:true});
  expect((await db.query(`SELECT suggested_user_id,topic_ids,study_level,day_part,dismissed_at IS NOT NULL AS gone
    FROM buddy_suggestions WHERE user_id=$1`,[a.user.id])).rows)
    .toEqual([{suggested_user_id:b.user.id,topic_ids:[],study_level:null,day_part:null,gone:true}]);
  expect(await read(a)).toEqual({...list,reason:'none',people:[]});
  expect(await read(b)).toEqual(before);
  await due(a);
  expect((await read(a)).people.map(p=>p.person.userId)).toEqual([c.user.id]);
  await api.put('/api/social/following/'+b.user.id).set(a.auth).expect(200);
});
test('authentication, malformed switch and id',async()=>{
  for(const req of [api.get(path),api.put(path),api.delete(path+'/'+crypto.randomUUID())]) await req.expect(401);
  const a=await register();
  for(const body of [{},{on:1},{on:true,extra:true}]) await api.put(path).set(a.auth).send(body).expect(400);
  await api.delete(path+'/bad').set(a.auth).expect(400);
});
test('constant queries for 1 and 200 candidates',async()=>{
  const {id}=await topic(),a=await setup([id]);
  async function measure(n:number){
    await db.query(`WITH u AS (INSERT INTO users(email) SELECT gen_random_uuid()||'@buddy.test'
      FROM generate_series(1,$2) RETURNING id),
      p AS (INSERT INTO user_profiles(user_id,username,topic_ids,suggest_since)
        SELECT id,id::text,ARRAY[$1::uuid],clock_timestamp() FROM u)
      INSERT INTO activity_sharing(user_id,kind) SELECT id,'sessions' FROM u`,[id,n]);
    const spy=vi.spyOn(pg.Client.prototype,'query');
    try{
      expect((await read(a)).people).toHaveLength(n===1?1:5);
      return spy.mock.calls.length;
    }finally{spy.mockRestore();}
  }
  const small=await measure(1);
  expect(small).toBeGreaterThan(0);
  await due(a);
  expect(await measure(199)).toBe(small);
});
