import pg from 'pg';
import { vi } from 'vitest';
import { addMember, createGroup, gurl } from '../../helpers/groups.ts';
import { message } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { test, expect } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';
const path = '/api/board/questions', answers = '/api/board/answers/', available = '/api/board/publishable';
async function setup(anonymous = true) {
  const asker = await register(), writer = await register(), other = await register();
  const room = await createRoom(asker, 'Board044');
  const topicId = (await db.query("SELECT id FROM topics WHERE name='Board044'")).rows[0].id;
  const questionId = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
    VALUES($1,$2,$3,'original',$4) RETURNING id`,[room.id,room.activeSessionId,asker.user.id,anonymous])).rows[0].id;
  await api.post('/api/rooms/'+room.id+'/close').set(asker.auth).expect(200);
  const input = { questionId, topicId, body:' edited ' };
  const question = (await api.post(path).set(asker.auth).send(input).expect(201)).body.question;
  const url = path+'/'+question.id;
  const reply = (who = writer) => api.post(url+'/answers').set(who.auth).send({body:' reply '});
  return { asker, writer, other, room, input, question, url, reply };
}

test('401 on all eight routes', async () => {
  const url = path+'/'+crypto.randomUUID();
  for (const call of [api.get(path),api.post(path),api.get(available),api.get(url),api.delete(url),
    api.post(url+'/answers'),api.put(url+'/accepted'),api.delete(answers+crypto.randomUUID())]) await call.expect(401);
});

test('eligibility, refusals, newest fifty, double publish and daily quota', async () => {
  const me = await register(), stranger = await register(), room = await createRoom(me,'Eligibility044');
  const topicId = (await db.query("SELECT id FROM topics WHERE name='Eligibility044'")).rows[0].id;
  const ids:string[] = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous,created_at)
    SELECT $1,$2,$3,'why',false,clock_timestamp()-i*interval '1 minute' FROM generate_series(1,55) i RETURNING id`,
    [room.id,room.activeSessionId,me.user.id])).rows.map(r=>r.id);
  const list = async (who=me) => (await api.get(available).set(who.auth).expect(200)).body.questions;
  const post = (questionId:string,who=me,body=' edit ') => api.post(path).set(who.auth).send({questionId,topicId,body});
  expect(await list()).toEqual([]);
  expect((await post(ids[0]).expect(409)).body.code).toBe('INVALID_STATE');
  await db.query('UPDATE questions SET deleted_at=clock_timestamp() WHERE id=$1',[ids[0]]);
  const m = await message(room.id,room.activeSessionId);
  await db.query('UPDATE room_messages SET question_id=$2 WHERE id=$1',[m,ids[1]]);
  const loose = await message(room.id,room.activeSessionId);
  await db.query('UPDATE room_messages SET question_id=$2 WHERE id=$1',[loose,ids[2]]);
  await db.query('UPDATE questions SET accepted_message_id=$2 WHERE id=$1',[ids[1],m]);
  await api.post('/api/rooms/'+room.id+'/close').set(me.auth).expect(200);
  for (const req of [post(ids[0]),post(crypto.randomUUID()),post(ids[2],stranger)])
    expect((await req.expect(404)).body.code).toBe('QUESTION_NOT_FOUND');
  expect((await post(ids[1]).expect(409)).body.code).toBe('INVALID_STATE');
  expect(await list(stranger)).toEqual([]);
  expect((await list()).map((q:{questionId:string})=>q.questionId)).toEqual(ids.slice(2,52));
  expect((await list())[0]).toMatchObject({room:{id:room.id},topic:{id:topicId},body:'why',answerCount:1});
  await post(ids[2],me,' ').expect(400);
  const both = await Promise.all([post(ids[2]),post(ids[2])]);
  expect(both.map(r=>r.status).sort()).toEqual([200,201]);
  const q = both[0].body.question;
  expect(q).toMatchObject({body:'edit',isAnonymous:false,author:{userId:me.user.id,displayName:'Ada'}});
  expect(both[1].body.question).toEqual(q);
  expect((await post(ids[2],me,'changed').expect(200)).body.question).toEqual(q);
  expect((await list())[0].questionId).toBe(ids[3]);
  for (const id of ids.slice(3,7)) await post(id).expect(201);
  expect((await post(ids[7]).expect(429)).body.code).toBe('RATE_LIMITED');
});

test.each(['private','left','banned','group'])('publish from %s without exposing place or private topic', async kind => {
  const host = await register(), group = await createGroup(host), me = await addMember(group.id,host);
  const room = kind==='group' ? (await api.post(gurl(group.id,'/room')).set(host.auth).expect(201)).body.room :
    await createRoom(host,'Secret044'+kind,{visibility:'private'});
  if (kind==='group') {
    room.activeSessionId = (await api.post('/api/rooms/'+room.id+'/join').set(host.auth).expect(200)).body.sessionId;
    await api.post(gurl(group.id,'/leave')).set(me.auth).expect(200);
  }
  else await db.query('INSERT INTO room_members(room_id,user_id,member_status) VALUES($1,$2,$3)',
    [room.id,me.user.id,kind==='private'?'active':kind]);
  const questionId = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
    VALUES($1,$2,$3,'why',true) RETURNING id`,[room.id,room.activeSessionId,me.user.id])).rows[0].id;
  await api.post('/api/rooms/'+room.id+'/close').set(host.auth).expect(200);
  const candidate = (await api.get(available).set(me.auth).expect(200)).body.questions[0];
  expect(candidate).toMatchObject({questionId,topic:null,room:kind==='private'?{id:room.id}:null});
  const topic = async (active:boolean) => (await db.query(`INSERT INTO topics(slug,name,is_active)
    VALUES(gen_random_uuid()::text,gen_random_uuid()::text,$1) RETURNING id`,[active])).rows[0].id;
  const post = (topicId:string) => api.post(path).set(me.auth).send({questionId,topicId,body:'why'});
  await post(await topic(false)).expect(400);
  await post(crypto.randomUUID()).expect(400);
  if (kind!=='group') await post((await db.query('SELECT topic_id FROM room_topics WHERE room_id=$1',[room.id])).rows[0].topic_id).expect(400);
  const published = (await post(await topic(true)).expect(201)).body.question;
  for (const response of [published,(await api.get(path+'/'+published.id).set(host.auth).expect(200)).body])
    for (const secret of [room.id,room.slug,room.title,room.activeSessionId,group.id,group.name,questionId,'Secret044'])
      expect(JSON.stringify(response)).not.toContain(secret);
});

test.each([true,false])('answer, accept, replace, remove and withdraw anonymous=%s', async anon => {
  const {asker,writer,other,question,url,reply,input} = await setup(anon);
  await api.post(url+'/answers').set(writer.auth).send({body:' '}).expect(400);
  const first = (await reply().expect(201)).body.answer;
  expect(first).toMatchObject({body:'reply',author:{userId:writer.user.id,displayName:'Ada'},isMine:true,isAccepted:false});
  const duplicate = (await reply().expect(409)).body;
  expect(duplicate.code).toBe('ALREADY_ANSWERED');
  const own = (await reply(asker).expect(201)).body.answer;
  expect(own.author.userId).toBe(asker.user.id);
  const accept = (answerId:string,who=asker) => api.put(url+'/accepted').set(who.auth).send({answerId});
  for (const who of [writer,other]) {
    expect((await accept(first.id,who).expect(403)).body.code).toBe('NOT_ASKER');
    expect((await api.delete(url).set(who.auth).expect(403)).body.code).toBe('NOT_YOUR_QUESTION');
  }
  const foreign = await setup();
  expect((await accept((await foreign.reply()).body.answer.id).expect(404)).body.code).toBe('ANSWER_NOT_FOUND');
  for (const id of [own.id,first.id,first.id])
    expect((await accept(id).expect(200)).body.question.acceptedAnswer).toMatchObject({id,isAccepted:true});
  const remove = (who=asker) => api.delete(answers+first.id).set(who.auth);
  expect((await remove(other).expect(403)).body.code).toBe('NOT_YOUR_ANSWER');
  await remove().expect(200);
  await remove(writer).expect(404);
  expect((await reply().expect(409)).body).toEqual(duplicate);
  expect((await api.get(url).set(writer.auth)).body).toMatchObject({question:{acceptedAnswer:null,answerCount:1},answers:[{id:own.id}]});
  const next = (await reply(other).expect(201)).body.answer;
  await accept(next.id).expect(200);
  await api.delete(answers+next.id).set(other.auth).expect(200);
  await reply(other).expect(201);
  await api.delete(url).set(asker.auth).expect(200);
  expect((await db.query('SELECT * FROM board_answers WHERE board_question_id=$1',[question.id])).rowCount).toBe(0);
  await api.get(url).set(other.auth).expect(404);
  expect((await api.post(path).set(asker.auth).send(input).expect(201)).body.question.id).not.toBe(question.id);
});

test('filters alone and combined, eleventh answer', async () => {
  await db.query('DELETE FROM board_questions');
  const {asker,writer,question,input} = await setup();
  const topic = (await db.query('INSERT INTO topics(slug,name) VALUES(gen_random_uuid()::text,gen_random_uuid()::text) RETURNING id')).rows[0].id;
  const ids = (await db.query(`INSERT INTO board_questions(author_user_id,is_anonymous,topic_id,body)
    SELECT CASE WHEN i=1 THEN $1::uuid ELSE $2::uuid END,true,$3,'q' FROM generate_series(1,11) i RETURNING id`,
    [writer.user.id,asker.user.id,topic])).rows.map(r=>r.id);
  for (const [i,id] of ids.entries()) await api.post(path+'/'+id+'/answers').set(writer.auth).send({body:'x'}).expect(i===10?429:201);
  const list = async (query:object) => (await api.get(path).query(query).set(asker.auth).expect(200)).body.questions
    .map((q:{id:string})=>q.id).filter((id:string)=>ids.includes(id)||id===question.id);
  expect(new Set(await list({topicId:topic}))).toEqual(new Set(ids));
  expect(await list({mine:true})).toHaveLength(11);
  expect(new Set(await list({unanswered:true}))).toEqual(new Set([ids[10],question.id]));
  expect(await list({mine:true,unanswered:true,topicId:input.topicId})).toEqual([question.id]);
});

test.each(['questions','answers'])('45 tied %s, constant queries and bad cursors', async kind => {
  const {asker,url,question,input} = await setup();
  const detail = kind==='answers', endpoint = detail?url:path;
  const seed = async (n:number) => db.query(detail ?
    `INSERT INTO board_answers(board_question_id,body,created_at) SELECT $1,'a','2099-01-01' FROM generate_series(1,$2) RETURNING id` :
    `INSERT INTO board_questions(topic_id,body,is_anonymous,created_at) SELECT $1,'q',false,'2099-01-01' FROM generate_series(1,$2) RETURNING id`,
    [detail?question.id:input.topicId,n]);
  if (!detail) await db.query('DELETE FROM board_questions');
  const list = (query={}) => api.get(endpoint).query(query).set(asker.auth);
  const small = await seed(2);
  if (detail) await api.put(url+'/accepted').set(asker.auth).send({answerId:small.rows[0].id}).expect(200);
  await drain();
  const count = async () => {
    const spy = vi.spyOn(pg.Client.prototype,'query');
    try {
      await list().expect(200);
      return spy.mock.calls.filter(call=>!/BEGIN|COMMIT|domain_events|pomodoro_cycles|session_participants/i.test(String((call as unknown[])[0]))).length;
    } finally { spy.mockRestore(); }
  };
  const before = await count();
  const ids = [...small.rows,...(await seed(43)).rows].map(r=>r.id).sort().reverse();
  expect(await count()).toBe(before);
  const seen:string[] = [];
  let cursor: string | null = null;
  for (const size of [20,20,5]) {
    const page: { question: { acceptedAnswer: { id: string } }; questions: {id:string}[]; answers: {id:string}[];
      nextCursor: string | null } = (await list(cursor?{before:cursor}:{}).expect(200)).body;
    if (detail) expect(page.question.acceptedAnswer.id).toBe(small.rows[0].id);
    const items = detail ? page.answers : page.questions;
    expect(items).toHaveLength(size);
    seen.push(...items.map((r:{id:string})=>r.id));
    cursor = page.nextCursor;
  }
  expect(cursor).toBeNull();
  expect(seen).toEqual(ids);
  await list({before:'bad'}).expect(400);
});

test.each([true,false])('held lock withdraw first=%s', async first => {
  const {asker,url,reply,question} = await setup();
  const lock = await db.connect();
  const wait = (n:number) => vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
    WHERE datname=current_database() AND wait_event_type='Lock'`)).rowCount).toBeGreaterThanOrEqual(n),{timeout:10000});
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM board_questions WHERE id=$1 FOR UPDATE',[question.id]);
    const del = () => api.delete(url).set(asker.auth);
    const one = (first?del():reply()).then(r=>r);
    await wait(1);
    const two = (first?reply():del()).then(r=>r);
    await wait(2);
    await lock.query('COMMIT');
    expect([(await one).status,(await two).status]).toEqual(first?[200,404]:[201,200]);
    expect((await db.query('SELECT id FROM board_answers WHERE board_question_id=$1',[question.id])).rowCount).toBe(0);
  } finally { await lock.query('ROLLBACK'); lock.release(); }
});
