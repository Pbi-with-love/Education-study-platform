import { expect, test, vi } from 'vitest';
import { api, db, register, iso } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';

const base = '/api/social/';
const get = async (a:Account,path:string) => (await api.get(base+path).set(a.auth).expect(200)).body;
const share = (a:Account,data:object) => api.put(base+'sharing').set(a.auth).send(data);
const follow = (a:Account,b:Account) => api.put(base+'following/'+b.user.id).set(a.auth);

import pg from 'pg';
import { createRoom } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { patch, published, pinned, say, consent, room } from '../../helpers/notes.ts';
import { createContainer } from '../../../src/main/container.ts';
import { config } from '../../../src/platform/config.ts';

const all={sessions:true,goals:true,achievements:true,notes:true};
const off={sessions:false,goals:false,achievements:false,notes:false};

test('live four kinds, two readers, rebuild, isolated switches and no backfill',async()=>{
  const a=await register(),b=await register(),c=await register();
  await share(b,all).expect(200);
  for(const reader of [a,c]) await follow(reader,b).expect(200);
  const r=await createRoom(b,'Circuits');
  const id=b.user.id,s=r.activeSessionId;
  await db.query("UPDATE session_participants SET left_at=joined_at+interval '4 minutes' WHERE session_id=$1",[s]);
  await db.query(`INSERT INTO session_goals(session_id,user_id,position,body,is_done,first_done_at)
    VALUES($1,$2,1,'one',true,clock_timestamp()),($1,$2,2,'two',true,clock_timestamp()),
    ($1,$2,3,'old',true,clock_timestamp()-interval '1 day')`,[s,id]);
  const note=await pinned(b,await say(r.id,b,'insight'));
  await patch(b,note,{public:true}).expect(200);
  await db.query('UPDATE room_sessions SET ended_at=clock_timestamp() WHERE id=$1',[s]);
  await drain();
  await share(b,all).expect(200);
  const page=await get(a,'feed');
  expect(await get(c,'feed')).toEqual(page);
  const common={id:expect.stringMatching(/^[a-f0-9]{32}$/),at:iso,
    person:{userId:id,username:b.user.username,displayName:'Ada',avatarUrl:expect.any(String)}};
  expect(page.items).toHaveLength(4);
  expect(page.items).toEqual(expect.arrayContaining([
    {...common,kind:'sessions',studyMinutes:4,focusMinutes:0,topic:{id:expect.any(String),name:'Circuits'}},
    {...common,kind:'goals',count:2},
    {...common,kind:'achievements',code:'first_room',name:'First Step',rarity:'common'},
    {...common,kind:'notes',note:(await published(a,[note]))[0],post:null},
  ]));
  const container=createContainer(config);
  try{await container.rebuildProgress();}finally{await container.closeStores();}
  expect(await get(a,'feed')).toEqual(page);
  await db.query('UPDATE session_goals SET is_done=false WHERE session_id=$1 AND position=1',[s]);
  expect((await get(a,'feed')).items).toContainEqual({...common,kind:'goals',count:1});
  await db.query("UPDATE activity_feed SET created_at=clock_timestamp() WHERE user_id=$1",[id]);
  for(const kind of Object.keys(all)){
    await share(b,{...off,[kind]:true}).expect(200);
    expect((await get(a,'feed')).items).toEqual([expect.objectContaining({kind})]);
    await share(b,{[kind]:false}).expect(200);
    expect((await get(c,'feed')).items).toEqual([]);
    await share(b,all).expect(200);
    expect((await get(a,'feed')).items).toEqual([]);
    await db.query("UPDATE activity_sharing SET since=clock_timestamp()-interval '1 hour' WHERE user_id=$1",[id]);
  }
});

test.each(['withdraw','message','contributor','suspend'])('note disappears on %s',async mode=>{
  const a=await register(),b=await register(),c=await register();
  await share(b,{notes:true}).expect(200);
  await follow(a,b).expect(200);
  const message=await say((await room(b)).id,c),note=await pinned(b,message);
  await patch(b,note,{public:true}).expect(200);
  await consent(c,note,true).expect(200);
  expect((await get(a,'feed')).items).toHaveLength(1);
  if(mode==='withdraw') await consent(c,note,false).expect(200);
  if(mode==='message') await db.query('UPDATE room_messages SET deleted_at=clock_timestamp() WHERE id=$1',[message]);
  if(mode==='contributor') await api.delete('/api/users/me').set(c.auth).send({password:'password'}).expect(200);
  if(mode==='suspend') await db.query("UPDATE users SET status='suspended' WHERE id=$1",[c.user.id]);
  expect(await get(a,'feed')).toEqual({ok:true,items:[],nextCursor:null});
});

test('microsecond ties across kinds, vanished boundary and invalid cursors',async()=>{
  const a=await register(),b=await register(),r=await room(b);
  await share(b,all).expect(200);
  await follow(a,b).expect(200);
  const ids=(await db.query(`WITH s AS (INSERT INTO room_sessions(room_id,ended_at)
    SELECT $1,clock_timestamp() FROM generate_series(1,13) RETURNING id),
    goals AS (INSERT INTO session_goals(session_id,user_id,position,body,is_done,first_done_at)
    SELECT id,$2,1,'goal',true,'2090-01-01T10:00:00.123456Z' FROM s)
    INSERT INTO activity_feed(user_id,activity_type,entity_type,entity_id,summary,metadata,created_at)
    SELECT $2,'session_studied','session',id,'secret',jsonb_build_object('roomId',$1::uuid,'studyMinutes',4,'focusMinutes',1),
    '2090-01-01T10:00:00.123456Z' FROM s RETURNING entity_id`,[r.id,b.user.id])).rows;
  const first=await get(a,'feed');
  expect(first.items).toHaveLength(20);
  expect(first.nextCursor).toBe('2090-01-01T10:00:00.123456Z_'+first.items[19].id);
  await db.query("DELETE FROM activity_feed WHERE user_id=$1 AND md5(concat_ws(':','sessions',user_id,entity_id))=ANY($2)",
    [b.user.id,first.items.map((row:{id:string})=>row.id)]);
  const last=await get(a,'feed?before='+first.nextCursor);
  expect(last.nextCursor).toBeNull();
  const keys=[...first.items,...last.items].map(row=>row.id);
  expect(new Set(keys).size).toBe(ids.length*2);
  expect(keys).toEqual([...new Set<string>(keys)].sort().reverse());
  for(const bad of ['','bad',first.nextCursor.replace('-01-','-22-'),first.nextCursor+'x'])
    expect((await api.get(base+'feed?before='+bad).set(a.auth).expect(400)).body.code).toBe('INVALID_INPUT');
});

test('constant queries with 2 and 20 people',async()=>{
  const a=await register(),r=await room(a);
  async function measure(n:number){
    await db.query(`WITH u AS (INSERT INTO users(email) SELECT gen_random_uuid()||'@social.test'
      FROM generate_series(1,$2) RETURNING id),
      p AS (INSERT INTO user_profiles(user_id,username) SELECT id,id::text FROM u),
      f AS (INSERT INTO user_follows(follower_user_id,followed_user_id) SELECT $1,id FROM u),
      sh AS (INSERT INTO activity_sharing(user_id,kind,since) SELECT id,'sessions','2001-01-01Z' FROM u)
      INSERT INTO activity_feed(user_id,activity_type,entity_type,entity_id,summary,metadata)
      SELECT id,'session_studied','session',$3,'secret',jsonb_build_object('roomId',$4::uuid,'studyMinutes',1,'focusMinutes',1)
      FROM u`,[a.user.id,n,r.sessionId,r.id]);
    const spy=vi.spyOn(pg.Client.prototype,'query');
    try{
      expect((await get(a,'feed')).items).toHaveLength(n===2?2:20);
      return spy.mock.calls.length;
    }finally{spy.mockRestore();}
  }
  await db.query('UPDATE room_sessions SET ended_at=clock_timestamp() WHERE id=$1',[r.sessionId]);
  const small=await measure(2);
  expect(small).toBeGreaterThan(0);
  expect(await measure(18)).toBe(small);
});

test('a post is an item of kind notes; its quotes are no items', async () => {
  const a=await register(),b=await register();
  await share(b,{notes:true}).expect(200);
  await follow(a,b).expect(200);
  const {id:roomId}=await room(b);
  const loose=await pinned(b,await say(roomId,b,'loose'));
  const quote=await pinned(b,await say(roomId,b,'quoted'));
  for(const note of [loose,quote]) await patch(b,note,{public:true}).expect(200);
  const post=(await api.post('/api/posts').set(b.auth).send({title:'T',body:'x'.repeat(301),noteIds:[quote]}).expect(201)).body.post;
  const card={id:post.id,title:'T',excerpt:'x'.repeat(300),author:expect.objectContaining({userId:b.user.id}),
    publishedAt:post.publishedAt,editedAt:null,helpfulCount:0,isCovered:false};
  const items=async()=>(await get(a,'feed')).items;
  const common={id:expect.stringMatching(/^[a-f0-9]{32}$/),at:iso,person:expect.objectContaining({userId:b.user.id}),kind:'notes'};
  const expected=[{...common,note:null,post:card},{...common,note:expect.objectContaining({id:loose}),post:null}];
  expect(await items()).toEqual(expected);
  const at=(await items())[0].at;
  await api.patch('/api/posts/'+post.id).set(b.auth).send({title:'T2'}).expect(200);
  expect((await items())[0]).toMatchObject({at,post:{title:'T2',editedAt:iso}});
  await db.query("UPDATE posts SET published_at=published_at-interval '1 day' WHERE id=$1",[post.id]);
  expect(await items()).toEqual([expected[1]]);
});
