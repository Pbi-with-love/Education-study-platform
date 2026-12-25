import { expect, test } from 'vitest';
import { api, db, register, iso } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';

const base = '/api/social/';
const get = async (a:Account,path:string) => (await api.get(base+path).set(a.auth).expect(200)).body;
const share = (a:Account,data:object) => api.put(base+'sharing').set(a.auth).send(data);
const follow = (a:Account,b:Account) => api.put(base+'following/'+b.user.id).set(a.auth);
const del = (a:Account,path:string,b:Account) => api.delete(base+path+'/'+b.user.id).set(a.auth);

import { room, patch, pinned, say } from '../../helpers/notes.ts';

async function buddySetup(a:Account,b:Account){
  const topic=(await db.query("INSERT INTO topics(slug,name) VALUES(gen_random_uuid(),'Study') RETURNING id")).rows[0].id;
  await db.query("UPDATE user_profiles SET topic_ids=ARRAY[$1::uuid] WHERE user_id=ANY($2)",[topic,[a.user.id,b.user.id]]);
  for(const who of [a,b]) await api.put(base+'buddies').set(who.auth).send({on:true}).expect(200);
  for(const who of [a,b]) expect((await get(who,'buddies')).buddies.people).toHaveLength(1);
  await del(a,'buddies',b).expect(200);
}

async function pair(){
  const a=await register(),b=await register(),c=await register();
  for(const who of [a,b]) await share(who,{notes:true}).expect(200);
  await buddySetup(a,b);
  await follow(a,b).expect(200);
  await follow(b,a).expect(200);
  await del(b,'followers',c).expect(200);
  const note=await pinned(b,await say((await room(b)).id,b));
  await patch(b,note,{public:true}).expect(200);
  expect((await get(a,'feed')).items).toHaveLength(1);
  return {a,b,c};
}

test('date-only export omits others and incoming removal',async()=>{
  const {a,b,c}=await pair();
  const data=async(who:Account)=>(await api.get('/api/users/me/export').set(who.auth).expect(200)).body.social;
  expect(await data(b)).toEqual({ranking:null,sharing:[{kind:'notes',since:iso}],following:[iso],removed:[iso],suggestions:{since:iso,dismissed:[]}});
  expect(await data(c)).toEqual({ranking:null,sharing:[],following:[],removed:[],suggestions:{since:null,dismissed:[]}});
  expect(await data(a)).toEqual({ranking:null,sharing:[{kind:'notes',since:iso}],following:[iso],removed:[],suggestions:{since:iso,dismissed:[iso]}});
});

test.each(['a','b','c'] as const)('cascade and all-column scan deleting %s',async key=>{
  const people=await pair(), who=people[key],other=key==='a'?people.b:people.a;
  await api.delete('/api/users/me').set(who.auth).send({password:'password'}).expect(200);
  const tables=await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public'");
  for(const {name} of tables.rows) expect((await db.query('SELECT 1 FROM '+name+' t WHERE to_jsonb(t)::text LIKE $1',
    ['%'+who.user.id+'%'])).rowCount,name).toBe(0);
  if(key==='c') expect((await get(people.b,'removed')).people).toEqual([]);
  else for(const path of ['following','followers','feed'])
    expect((await get(other,path))[path==='feed'?'items':'people']).toEqual([]);
});

test('suspensions hide profiles, counts, both directions and feed while preserving the removed list',async()=>{
  const {a,b,c}=await pair();
  await db.query("UPDATE users SET status='suspended' WHERE id=ANY($1)",[[b.user.id,c.user.id]]);
  for(const path of ['following','followers','feed'])
    expect((await get(a,path))[path==='feed'?'items':'people']).toEqual([]);
  expect((await get(a,'people/'+a.user.id)).profile.counts).toEqual({following:0,followers:0});
  await api.get(base+'people/'+b.user.id).set(a.auth).expect(404);
  await follow(a,b).expect(404);
  await db.query("UPDATE users SET status='active' WHERE id=$1",[b.user.id]);
  expect((await get(b,'removed')).people).toMatchObject([{ person: { userId: c.user.id } }]);
});

test('suspension hides a buddy while the opposite dismissal stays private',async()=>{
  const a=await register(),b=await register();
  for(const who of [a,b]) await share(who,{notes:true}).expect(200);
  await buddySetup(a,b);
  await db.query("UPDATE users SET status='suspended' WHERE id=$1",[a.user.id]);
  expect((await get(b,'buddies')).buddies.people).toEqual([]);
  await api.put(base+'buddies').set(a.auth).send({on:true}).expect(403);
});
