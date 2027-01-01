import { expect, test } from 'vitest';
import { createClient } from 'redis';
import { redisUrl } from '../../helpers/env.ts';
import { api, db, register, createRoom, createAndVacate, vacate } from '../../helpers/fixtures.ts';
import { client, connect, waitFor } from '../../helpers/socket.ts';
import { logs, restart } from '../../helpers/boot.ts';
import { drain } from '../../helpers/events.ts';

type User = Awaited<ReturnType<typeof register>>;
const path = '/api/users/me';
const remove = (who: User, password='password') => api.delete(path).set(who.auth).send({ password });
async function snapshot() {
  const { rows } = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  const result: Record<string,string[]> = {};
  for (const { name } of rows)
    result[name] = (await db.query('SELECT to_jsonb(t)::text AS line FROM '+name+' t ORDER BY 1')).rows.map(r=>r.line);
  return result;
}
async function seed() {
  const me = await register(), other = await register(), room = await createRoom(me);
  const uid = me.user.id, foreign = other.user.id, id = room.id, sid = room.activeSessionId;
  await api.post('/api/rooms/'+id+'/join').set(other.auth).expect(200);
  const tab = await connect(me.token);
  await tab.emitWithAck('room:join',{ roomId:id });
  const display = crypto.randomUUID();
  await db.query('UPDATE user_profiles SET display_name=$2 WHERE user_id=$1',[uid,display]);
  await db.query("INSERT INTO session_goals(session_id,user_id,position,body) VALUES($1,$2,1,'goal')",[sid,uid]);
  const q = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
    VALUES($1,$2,$3,'kept question',false) RETURNING id`,[id,sid,uid])).rows[0].id;
  await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous,deleted_at)
    VALUES($1,$2,$3,'erased question',true,clock_timestamp())`,[id,sid,uid]);
  const m = (await db.query(`INSERT INTO room_messages(room_id,session_id,sender_user_id,body,question_id,message_type)
    VALUES($1,$2,$3,'kept message',$4,'text') RETURNING id`,[id,sid,uid,q])).rows[0].id;
  await db.query('UPDATE questions SET accepted_message_id=$2 WHERE id=$1',[q,m]);
  await db.query(`INSERT INTO room_messages(room_id,session_id,sender_user_id,body,deleted_at)
    VALUES($1,$2,$3,'erased message',clock_timestamp())`,[id,sid,uid]);
  await db.query("INSERT INTO message_reactions(message_id,user_id,reaction_code) VALUES($1,$2,'x'),($1,$3,'x')",[m,uid,foreign]);
  await db.query('INSERT INTO question_votes(question_id,user_id) VALUES($1,$2)',[q,uid]);
  await db.query(`INSERT INTO reports(room_id,reporter_user_id,reported_user_id,target_type,target_id,reason)
    VALUES($1,$2,$3,'user',$3,'sent'),($1,$3,$2,'user',$2,'person'),
    ($1,$3,$2,'message',$4,'message'),($1,$3,$2,'question',$5,'question')`,[id,uid,foreign,m,q]);
  return { me,other,tab,uid,id,sid,display,m,q };
}

test('erase all identifiers and deleted texts, retain detached content and reports, preserve metrics and summaries on rebuild', async () => {
  const {me,other,uid,id,sid,display,m,q} = await seed();
  // Yesterday noon UTC: inside the week shown, and never across midnight.
  const joined = new Date((Math.floor(Date.now()/86_400_000)-0.5)*86_400_000);
  const left = new Date(joined.getTime()+600_000);
  await db.query(`UPDATE session_participants SET joined_at=$3,left_at=$4,last_seen_at=$4
    WHERE session_id=$1 AND user_id=$2`,[sid,other.user.id,joined,left]);
  await db.query("UPDATE domain_events SET payload=jsonb_set(payload,'{joinedAt}',to_jsonb($2::text)) WHERE user_id=$1 AND type='session.joined'",
    [other.user.id,joined.toISOString()]);
  await drain();
  const topic = crypto.randomUUID();
  await db.query("INSERT INTO topics(id,name,slug) VALUES($1,'Deletion',$1::uuid::text)",[topic]);
  await db.query('INSERT INTO user_topic_progress(user_id,topic_id) VALUES($1,$2)',[uid,topic]);
  await db.query('INSERT INTO user_achievements(user_id,achievement_id) SELECT $1,id FROM achievements LIMIT 1 ON CONFLICT DO NOTHING',[uid]);
  await db.query('INSERT INTO user_daily_metrics(user_id,metric_date) VALUES($1,current_date) ON CONFLICT DO NOTHING',[uid]);
  await db.query("INSERT INTO activity_feed(user_id,activity_type,entity_type,summary) VALUES($1,'session_studied','session','activity')",[uid]);
  const metrics = async () => (await api.get('/api/users/metrics').set(other.auth).expect(200)).body;
  const summary = async () => (await api.get('/api/sessions/'+sid+'/summary').set(other.auth).expect(200)).body.summary;
  const before = await metrics(), original = await summary();
  expect(original.room.goalsTotal).toBe(1);
  expect(original.me.studyMinutes).toBe(10);
  await remove(me).expect(200,{ok:true});
  const all = JSON.stringify(await snapshot());
  for (const value of [uid,me.credentials.email,me.credentials.username,display]) expect(all.includes(value)).toBe(false);
  for (const table of ['questions','room_messages']) {
    const rows = (await db.query('SELECT * FROM '+table+' WHERE room_id=$1',[id])).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].body).toMatch(/^kept/);
  }
  expect((await db.query('SELECT reason FROM reports WHERE room_id=$1 ORDER BY reason',[id])).rows.map(r=>r.reason))
    .toEqual(['message','question','sent']);
  expect((await db.query('SELECT accepted_message_id FROM questions WHERE id=$1',[q])).rows[0].accepted_message_id).toBe(m);
  expect(await metrics()).toEqual(before);
  expect(await summary()).toMatchObject({me:original.me,room:{goalsTotal:0},participants:[{userId:other.user.id}]});
  await db.query("INSERT INTO domain_events(type,user_id) VALUES('user.timezone_changed',$1)",[other.user.id]);
  await drain();
  expect(await metrics()).toEqual(before);
});

test.each(['study_rooms','session_participants','questions','room_messages','domain_events','users'])('rollback at %s keeps every table and socket', async table => {
  const {me,tab} = await seed();
  const op = ['study_rooms','session_participants'].includes(table) ? 'UPDATE' : 'DELETE';
  await db.query(`CREATE FUNCTION abort026b() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'abort'; END $$;
    CREATE TRIGGER abort026b BEFORE ${op} ON ${table} FOR EACH ROW EXECUTE FUNCTION abort026b()`);
  try {
    const before = await snapshot();
    await remove(me).expect(500);
    expect(await snapshot()).toEqual(before);
    expect(tab.connected).toBe(true);
  } finally { await db.query('DROP FUNCTION abort026b() CASCADE'); }
});

test('cookie, login, grace, access and handshake invalidated and names reusable', async () => {
  const me = await register();
  const first = me.res.headers['set-cookie'][0].split(';')[0];
  const refresh = (cookie:string) => api.post('/api/auth/refresh').set('Cookie',cookie);
  const next = (await refresh(first).expect(200)).headers['set-cookie'][0].split(';')[0];
  const response = await remove(me).expect(200);
  expect(response.headers['set-cookie'][0]).toMatch(/^refresh_token=;/);
  expect((await api.post('/api/auth/login').send(me.credentials).expect(401)).body.code).toBe('INVALID_CREDENTIALS');
  await api.get('/api/auth/me').set(me.auth).expect(401);
  for (const token of [first,next]) await refresh(token).expect(401);
  await waitFor(client(me.token),'connect_error');
  await api.post('/api/auth/register').send(me.credentials).expect(201);
});

test('multiple rooms choose oldest moderator then visible stay, close viewer only, preserve archive', async () => {
  const owner = await register(), older = await register(), newer = await register();
  const [a,b,c,d] = [await createAndVacate(owner), await createAndVacate(owner),
    await createAndVacate(owner), await createAndVacate(owner)];
  for (const room of [a,b]) for (const user of [older,newer]) {
    const url = '/api/rooms/'+room.id;
    await api.post(url+'/join').set(user.auth).expect(200);
    if (room===a) await api.patch(url+'/members/'+user.user.id).set(owner.auth).send({role:'moderator'}).expect(200);
    if (room===a) await vacate(user);
    else expect((await (await connect(user.token)).emitWithAck('room:join',{roomId:room.id})).ok).toBe(true);
  }
  const viewer = await register();
  expect((await (await connect(viewer.token)).emitWithAck('room:join',{roomId:c.id,lurk:true})).ok).toBe(true);
  await api.post('/api/rooms/'+d.id+'/close').set(owner.auth).expect(200);
  await remove(owner).expect(200);
  for (const room of [a,b]) {
    expect((await db.query('SELECT host_user_id FROM study_rooms WHERE id=$1',[room.id])).rows[0].host_user_id).toBe(older.user.id);
    expect((await db.query("SELECT user_id FROM room_members WHERE room_id=$1 AND role='host'",[room.id])).rows).toEqual([{user_id:older.user.id}]);
  }
  for (const room of [c,d]) expect((await db.query('SELECT host_user_id,status FROM study_rooms WHERE id=$1',[room.id])).rows)
    .toEqual([{host_user_id:null,status:'archived'}]);
});

test('Deleted user in history, join, snapshot, feed and accepted answer', async () => {
  const {me,other,id,m} = await seed();
  const socket = await connect(other.token);
  await socket.emitWithAck('room:join',{roomId:id});
  await remove(me).expect(200);
  const room = '/api/rooms/'+id;
  const snapshot = (await (await connect(other.token)).emitWithAck('room:join',{roomId:id})).data;
  const deleted = {senderUserId:null,senderName:'Deleted user',senderAvatarUrl:null};
  expect(snapshot.questions[0].acceptedAnswer).toMatchObject(deleted);
  for (const data of [snapshot,(await api.get(room+'/messages').set(other.auth).expect(200)).body,
    (await api.post(room+'/join').set(other.auth).expect(200)).body])
    expect(data.messages).toMatchObject([{id:m,...deleted}]);
  expect((await api.get('/api/rooms/knowledge-feed').set(other.auth).expect(200)).body.feed)
    .toContainEqual(expect.objectContaining({id:m,senderName:'Deleted user'}));
});

test('wrong password leaves data intact and shares ten login failures and 429 log', async () => {
  // The login limit also counts in memory, where an earlier test left a failed login.
  await restart();
  const me = await register();
  const redis = createClient({url:redisUrl});
  await redis.connect();
  const reset = async () => {
    const keys = await redis.keys('login:*');
    if (keys.length) await redis.del(keys);
  };
  try {
    await reset();
    await api.delete(path).set(me.auth).send({}).expect(400);
    const before = await snapshot();
    for (let i=0;i<10;i++) await remove(me,'wrong').expect(403,{ok:false,code:'WRONG_PASSWORD',message:'The password is not correct.'});
    expect(await snapshot()).toEqual(before);
    const response = await remove(me).expect(429);
    expect(logs().filter(l=>l.reqId===response.headers['x-request-id'])).toMatchObject([{status:429,code:'RATE_LIMITED'}]);
    await api.post('/api/auth/login').send(me.credentials).expect(429);
  } finally { await reset(); await redis.quit(); }
});
