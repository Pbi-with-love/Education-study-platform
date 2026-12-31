import { expect, test } from 'vitest';
import { api, db, register, vacate } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';

const base = '/api/social/';
const get = async (a:Account,path:string) => (await api.get(base+path).set(a.auth).expect(200)).body;
const share = (a:Account,data:object) => api.put(base+'sharing').set(a.auth).send(data);
const follow = (a:Account,b:Account) => api.put(base+'following/'+b.user.id).set(a.auth);
const del = (a:Account,path:string,b:Account) => api.delete(base+path+'/'+b.user.id).set(a.auth);

import { group, chat, pinned, room, say, patch } from '../../helpers/notes.ts';
const all={sessions:true,goals:true,notes:true,achievements:true};
const empty={ok:true,items:[],nextCursor:null};

test('removed and silent profiles and refusals are identical',async()=>{
  const a=await register(),b=await register(),path='people/'+b.user.id;
  const before=await get(a,path), denied=(await follow(a,b).expect(403)).body;
  expect(before.profile).toMatchObject({canFollow:false,counts:null,isRemoved:false});
  expect(denied).toEqual({ok:false,code:'CANNOT_FOLLOW',message:'You cannot follow this person right now.'});
  await del(b,'followers',a).expect(200);
  await share(b,all).expect(200);
  expect(await get(a,path)).toEqual(before);
  expect((await follow(a,b).expect(403)).body).toEqual(denied);
});

test('removed is private to the owner while other social reads still hide suspended accounts', async () => {
  const owner = await register(), target = await register(), other = await register();
  for (const account of [owner, target, other]) await share(account, all).expect(200);
  await follow(owner, target).expect(200);
  await follow(target, other).expect(200);
  await follow(target, owner).expect(200);
  await del(owner, 'followers', target).expect(200);
  const before = await get(owner, 'removed');
  expect(before.people).toMatchObject([{ person: { userId: target.user.id } }]);
  expect((await get(owner, 'following')).people).toHaveLength(1);
  expect((await get(other, 'followers')).people).toHaveLength(1);
  await db.query("UPDATE users SET status='suspended' WHERE id=$1", [target.user.id]);
  expect((await get(owner, 'following')).people).toEqual([]);
  expect((await get(other, 'followers')).people).toEqual([]);
  await api.get(base + 'people/' + target.user.id).set(owner.auth).expect(404);
  expect((await get(other, 'removed')).people).toEqual([]);
  expect(await get(owner, 'removed')).toEqual(before);
  await db.query("UPDATE users SET status='active' WHERE id=$1", [target.user.id]);
  await api.delete('/api/users/me').set(target.auth).send({ password: 'password' }).expect(200);
  expect((await get(owner, 'removed')).people).toEqual([]);
});

async function study(a:Account,id:string,n:number){
  await db.query(`WITH s AS (INSERT INTO room_sessions(room_id,ended_at)
    SELECT $2,clock_timestamp() FROM generate_series(1,$3) RETURNING id,room_id)
    INSERT INTO activity_feed(user_id,activity_type,entity_type,entity_id,summary,metadata)
    SELECT $1,'session_studied','session',id,'secret',jsonb_build_object('roomId',room_id,'studyMinutes',4,'focusMinutes',1) FROM s`,
    [a.user.id,id,n]);
}

test('private and group rooms and chat invisible, mixed pages 20 then 1',async()=>{
  const g=await group(),a=await register(),b=g.owner;
  await share(b,all).expect(200);
  await follow(a,b).expect(200);
  const before=await get(a,'feed');
  expect(before).toEqual(empty);
  const hidden=await room(b,'private');
  await study(b,hidden.id,15);
  await study(b,g.roomId,15);
  await pinned(b,await chat(g.id,g.a),'group');
  await pinned(b,await say(g.roomId,g.a),'group');
  expect(await get(a,'feed')).toEqual(before);
  await vacate(b); // one live seat per account (091)
  await study(b,(await room(b)).id,21);
  await study(b,hidden.id,1);
  const first=await get(a,'feed');
  expect(first.items).toHaveLength(20);
  const last=await get(a,'feed?before='+first.nextCursor);
  expect(last.items).toHaveLength(1);
  expect(last.nextCursor).toBeNull();
});

test('live stay and goals wait for end, scan every route, strangers, former and removed readers',async()=>{
  const g=await group(),b=g.owner,a=await register(),asker=g.a;
  const results=[(await share(b,all).expect(200)).body,(await follow(a,b).expect(200)).body];
  const r=await room(b);
  await db.query(`INSERT INTO activity_feed(user_id,activity_type,entity_type,entity_id,summary,metadata)
    VALUES($1,'session_studied','session',$2,'secret',jsonb_build_object('roomId',$3::uuid,'studyMinutes',3,'focusMinutes',1))`,
    [b.user.id,r.sessionId,r.id]);
  const goal=(await db.query(`INSERT INTO session_goals(session_id,user_id,position,body,is_done,first_done_at)
    VALUES($1,$2,1,'goal-secret',true,clock_timestamp()) RETURNING id`,[r.sessionId,b.user.id])).rows[0].id;
  expect(await get(a,'feed')).toEqual(empty);
  await db.query('UPDATE room_sessions SET ended_at=clock_timestamp() WHERE id=$1',[r.sessionId]);
  expect((await get(a,'feed')).items).toHaveLength(2);
  const q=(await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
    VALUES($1,$2,$3,'question-secret',true) RETURNING id`,[r.id,r.sessionId,asker.user.id])).rows[0].id;
  const note=await pinned(b,await say(r.id,b,'answer',{questionId:q}));
  await patch(b,note,{public:true}).expect(200);
  for(const path of ['feed','sharing','following','followers','removed','people/'+b.user.id]) results.push(await get(a,path));
  expect((await get(a,'feed')).items).toHaveLength(3);
  expect(await get(b,'feed')).toEqual(empty);
  expect(await get(g.b,'feed')).toEqual(empty);
  results.push((await del(a,'following',b).expect(200)).body);
  expect(await get(a,'feed')).toEqual(empty);
  await follow(a,b).expect(200);
  results.push((await del(b,'followers',a).expect(200)).body,await get(b,'removed'));
  expect(await get(a,'feed')).toEqual(empty);
  results.push((await del(b,'removed',a).expect(200)).body);
  const rooms=(await db.query('SELECT title,slug FROM study_rooms WHERE id=ANY($1)',[[r.id,g.roomId]])).rows;
  for(const secret of [q,goal,r.id,r.sessionId,g.id,g.roomId,'Graph club','goal-secret','question-secret',
    asker.user.id,asker.user.username,...rooms.flatMap(row=>[row.title,row.slug])])
    if(secret) expect(JSON.stringify(results)).not.toContain(secret);
});
