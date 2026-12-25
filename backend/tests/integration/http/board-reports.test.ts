import { test, expect } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';
const path = '/api/board/questions', reports = '/api/reports';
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

test.each(['boardQuestionId','boardAnswerId'])('%s target, copy, threshold, age, deletion, dismissal and lists', async key => {
  const {asker,writer,other,room,question,url,reply} = await setup();
  const admin = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[admin.user.id]);
  const answer = (await reply().expect(201)).body.answer;
  const q = key==='boardQuestionId', target = q?question:answer;
  const send = (who=other,id=target.id) => api.post(reports).set(who.auth).send({[key]:id,reason:'x'});
  await api.post(reports).set(other.auth).send({reason:'x'}).expect(400);
  await api.post(reports).set(other.auth).send({reason:'x',boardQuestionId:question.id,boardAnswerId:answer.id}).expect(400);
  expect((await send(q?asker:writer).expect(403)).body.code).toBe('INVALID_TARGET');
  expect((await send(other,crypto.randomUUID()).expect(404)).body.code).toBe(q?'QUESTION_NOT_FOUND':'ANSWER_NOT_FOUND');
  await db.query("UPDATE users SET created_at=clock_timestamp()-interval '6 days' WHERE id=$1",[other.user.id]);
  await send().expect(201);
  await db.query("UPDATE users SET created_at=clock_timestamp()-interval '8 days' WHERE id=$1",[other.user.id]);
  await send().expect(200);
  const check = async (covered:boolean) => {
    for (const who of [asker,writer,other]) {
      const page = (await api.get(url).set(who.auth).expect(200)).body;
      expect(q?page.question:page.answers[0]).toMatchObject({body:target.body,isCovered:covered});
      expect(JSON.stringify(page)).not.toMatch(/reportCount|reports/);
    }
  };
  for (let i=1;i<=3;i++) {
    const who = await register();
    await db.query("UPDATE users SET created_at=clock_timestamp()-interval '7 days' WHERE id=$1",[who.user.id]);
    await send(who).expect(201);
    if (i===1) await api.delete('/api/users/me').set(who.auth).send({password:'password'}).expect(200);
    await check(i===3);
  }
  // A closed room refuses its report list; reopen it to read it.
  await db.query("UPDATE study_rooms SET status='active' WHERE id=$1",[room.id]);
  expect((await api.get('/api/rooms/'+room.id+'/reports').set(asker.auth).expect(200)).body.reports).toEqual([]);
  const read = async () => (await api.get('/api/admin/reports').set(admin.auth).expect(200)).body.reports
    .filter((r:{targetId:string})=>r.targetId===target.id);
  const rows = await read();
  expect(rows).toHaveLength(4);
  expect(rows[0]).toMatchObject({room:null,group:null,isAnonymous:q,content:target.body,contentState:'visible',
    reportedUser:q?null:{userId:writer.user.id}});
  expect(JSON.stringify(rows)).not.toContain(asker.user.id);
  await api.patch('/api/admin/reports/'+rows[0].id).set(admin.auth).send({status:'dismissed',note:'x'}).expect(200);
  await check(false);
  await api.delete(url).set(asker.auth).expect(200);
  expect((await read())[0]).toMatchObject({content:target.body,contentState:'gone'});
});

test('board reports share the ten report limit', async () => {
  const {other,question} = await setup();
  for (let i=0;i<11;i++) await api.post(reports).set(other.auth).send({boardQuestionId:question.id,reason:'x'})
    .expect(i===0?201:i===10?429:200);
});

test('an answer the asker removed, or one that was never there, cannot be reported', async () => {
  const {asker,other,reply} = await setup();
  const id = (await reply().expect(201)).body.answer.id;
  await api.delete('/api/board/answers/'+id).set(asker.auth).expect(200);
  for (const boardAnswerId of [id,crypto.randomUUID()])
    expect((await api.post(reports).set(other.auth).send({boardAnswerId,reason:'x'}).expect(404)).body.code)
      .toBe('ANSWER_NOT_FOUND');
});
