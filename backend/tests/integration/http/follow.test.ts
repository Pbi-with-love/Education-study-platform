import { expect, test, vi } from 'vitest';
import { api, db, register, iso } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';

const base = '/api/social/';
const get = async (a:Account,path:string) => (await api.get(base+path).set(a.auth).expect(200)).body;
const share = (a:Account,data:object) => api.put(base+'sharing').set(a.auth).send(data);
const follow = (a:Account,b:Account) => api.put(base+'following/'+b.user.id).set(a.auth);
const del = (a:Account,path:string,b:Account) => api.delete(base+path+'/'+b.user.id).set(a.auth);

test('all eleven routes require authentication', async () => {
  const id = crypto.randomUUID();
  for (const path of ['following','followers','removed','feed','sharing','people/'+id])
    await api.get(base+path).expect(401);
  for (const path of ['following/'+id,'sharing']) await api.put(base+path).expect(401);
  for (const path of ['following','followers','removed']) await api.delete(base+path+'/'+id).expect(401);
});

test('default, partial and invalid sharing, active repeat after off, unfollow twice', async () => {
  const a=await register(), b=await register();
  const off={sessions:false,notes:false,achievements:false,goals:false};
  expect(await get(b,'sharing')).toEqual({ok:true,sharing:off});
  await share(b,{sessions:true}).expect(200);
  for(const body of [{},{sessions:false,x:true},{goals:1}]) await share(b,body).expect(400);
  expect((await get(b,'sharing')).sharing).toEqual({...off,sessions:true});
  await follow(a,b).expect(200);
  const first=await get(a,'following');
  expect(first.people).toMatchObject([{person:{userId:b.user.id},since:iso}]);
  expect((await get(a,'people/'+b.user.id)).profile).toMatchObject({isMe:false,isFollowing:true,
    followsMe:false,isRemoved:false,counts:{followers:1,following:0}});
  await share(b,off).expect(200);
  await follow(a,b).expect(200);
  expect(await get(a,'following')).toEqual(first);
  expect((await get(b,'people/'+b.user.id)).profile).toMatchObject({isMe:true,canFollow:false,counts:{followers:1,following:0}});
  for(let i=0;i<2;i++) await del(a,'following',b).expect(200);
  expect((await get(b,'followers')).people).toEqual([]);
});

test('self, unknown and malformed targets',async()=>{
  const a=await register();
  for(const path of ['following','followers','people']){
    const call=(id:string)=> (path==='following'?api.put(base+path+'/'+id):
      path==='followers'?api.delete(base+path+'/'+id):api.get(base+path+'/'+id)).set(a.auth);
    if(path!=='people') expect((await call(a.user.id).expect(403)).body.code).toBe('INVALID_TARGET');
    expect((await call(crypto.randomUUID()).expect(404)).body.code).toBe('USER_NOT_FOUND');
    await call('bad').expect(400);
  }
});

test('21st attempt counts refusals and ignores repeats',async()=>{
  const a=await register(), b=await register(), c=await register();
  await share(b,{notes:true}).expect(200);
  for(let i=0;i<22;i++) await follow(a,b).expect(200);
  for(let i=0;i<19;i++) await follow(a,c).expect(403);
  expect((await follow(a,c).expect(429)).body.code).toBe('RATE_LIMITED');
  await follow(a,b).expect(200);
});

async function users(n:number):Promise<string[]> {
  return (await db.query(`WITH u AS (INSERT INTO users(email) SELECT gen_random_uuid()||'@social.test'
    FROM generate_series(1,$1) RETURNING id)
    INSERT INTO user_profiles(user_id,username) SELECT id,id::text FROM u RETURNING user_id`,[n])).rows.map(r=>r.user_id);
}
test('concurrent 500th and 501st, active repeat at cap',async()=>{
  const a=await register(),b=await register(),c=await register();
  await db.query('INSERT INTO user_follows(follower_user_id,followed_user_id) SELECT $1,unnest($2::uuid[])',[a.user.id,await users(499)]);
  for(const who of [b,c]) await share(who,{goals:true}).expect(200);
  const results=await Promise.all([follow(a,b),follow(a,c)]);
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  expect(results.find(r=>r.status===409)?.body.code).toBe('FOLLOW_LIMIT');
  await follow(a,results[0].status===200?b:c).expect(200);
});

test.each(['following','followers','removed'])('%s private, 45 ties and vanished cursor',async path=>{
  const a=await register(), stranger=await register(), ids=(await users(45)).sort().reverse();
  await db.query(`INSERT INTO user_follows(follower_user_id,followed_user_id,created_at,removed_at)
    SELECT CASE WHEN $3 THEN $1::uuid ELSE id END,CASE WHEN $3 THEN id ELSE $1::uuid END,
    statement_timestamp(),CASE WHEN $4 THEN statement_timestamp() END FROM unnest($2::uuid[]) id`,
    [a.user.id,ids,path==='following',path==='removed']);
  expect((await get(stranger,path)).people).toEqual([]);
  await api.get(base+path+'?before=bad').set(a.auth).expect(400);
  const all:string[]=[];
  let cursor='';
  for(const length of [20,20,5]){
    const page=await get(a,path+cursor);
    expect(page.people).toHaveLength(length);
    all.push(...page.people.map((row:{person:{userId:string}})=>row.person.userId));
    if(!cursor) await db.query('DELETE FROM user_follows WHERE follower_user_id=$1 OR followed_user_id=$1',[ids[19]]);
    if(length===5) expect(page.nextCursor).toBeNull();
    cursor='?before='+page.nextCursor;
  }
  expect(all).toEqual(ids);
});

test.each([true,false])('remove, resist unfollow, allow without restoring, prior follow=%s',async prior=>{
  const a=await register(),b=await register();
  for(const who of [a,b]) await share(who,{notes:true}).expect(200);
  await follow(b,a).expect(200);
  if(prior) await follow(a,b).expect(200);
  for(let i=0;i<2;i++) await del(b,'followers',a).expect(200);
  await del(a,'following',b).expect(200);
  await follow(a,b).expect(403);
  expect((await get(b,'people/'+a.user.id)).profile).toMatchObject({isRemoved:true,isFollowing:true,followsMe:false});
  expect((await get(b,'removed')).people).toMatchObject([{person:{userId:a.user.id}}]);
  expect((await get(a,'removed')).people).toEqual([]);
  for(let i=0;i<2;i++) await del(b,'removed',a).expect(200);
  expect((await get(b,'followers')).people).toEqual([]);
  await follow(a,b).expect(200);
});

test.each([true,false])('held user row, removal first=%s always wins',async first=>{
  const a=await register(),b=await register();
  await share(b,{notes:true}).expect(200);
  const lock=await db.connect();
  try{
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[a.user.id]);
    const start=(remove:boolean)=>(remove?del(b,'followers',a):follow(a,b)).then(r=>r.status);
    const wait=(n:number)=>vi.waitFor(async()=>expect((await db.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'")).rowCount).toBeGreaterThanOrEqual(n));
    const one=start(first);
    await wait(1);
    const two=start(!first);
    await wait(2);
    await lock.query('COMMIT');
    const statuses=await Promise.all([one,two]);
    expect(statuses[first?0:1]).toBe(200);
    expect([200,403]).toContain(statuses[first?1:0]);
    expect((await get(b,'removed')).people).toMatchObject([{person:{userId:a.user.id}}]);
    await follow(a,b).expect(403);
  }finally{await lock.query('ROLLBACK');lock.release();}
});

test('removing a suspended follower gives the same success and survives reinstatement',async()=>{
  const a=await register(),b=await register();
  await share(b,{notes:true}).expect(200);
  await follow(a,b).expect(200);
  await db.query("UPDATE users SET status='suspended' WHERE id=$1",[a.user.id]);
  const removed=await del(b,'followers',a).expect(200);
  expect((await get(b,'removed')).people).toMatchObject([{person:{userId:a.user.id},since:iso}]);
  await db.query("UPDATE users SET status='active' WHERE id=$1",[a.user.id]);
  expect((await get(b,'followers')).people).toEqual([]);
  await follow(a,b).expect(403);
  expect(removed.body).toEqual((await del(b,'followers',a).expect(200)).body);
});

test('removed pages and cursor contents are identical during and after suspension', async () => {
  const owner = await register(), removed = await register();
  await del(owner, 'followers', removed).expect(200);
  await db.query(`INSERT INTO user_follows(follower_user_id,followed_user_id,removed_at)
    SELECT id,$1,clock_timestamp()-interval '1 day' FROM unnest($2::uuid[]) id`, [owner.user.id, await users(22)]);
  const pages = async () => {
    const first = await get(owner, 'removed');
    return [first, await get(owner, 'removed?before=' + first.nextCursor)];
  };
  const before = await pages();
  expect(before.map(page => page.people.length)).toEqual([20, 3]);
  expect(before[0].people[0]).toEqual({
    person: { userId: removed.user.id, username: removed.user.username,
      displayName: removed.user.displayName, avatarUrl: removed.user.avatarUrl },
    since: iso,
  });
  expect(before[1].nextCursor).toBeNull();
  await db.query("UPDATE users SET status='suspended' WHERE id=$1", [removed.user.id]);
  expect(await pages()).toEqual(before);
  await db.query("UPDATE users SET status='active' WHERE id=$1", [removed.user.id]);
  expect(await pages()).toEqual(before);
});
