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

test.each(['question','answer','accepted'])('hide and restore %s for all roles', async kind => {
  const {asker,writer,other,question,url,reply,input} = await setup();
  const admin = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[admin.user.id]);
  const answerId = (await reply().expect(201)).body.answer.id;
  const accept = (who=asker) => api.put(url+'/accepted').set(who.auth).send({answerId});
  if (kind==='accepted') await accept().expect(200);
  const q = kind==='question', target = q?question.id:answerId;
  const report = (who=other,questionTarget=q) => api.post('/api/reports').set(who.auth)
    .send({reason:'x',...(questionTarget?{boardQuestionId:question.id}:{boardAnswerId:answerId})});
  await report().expect(201);
  const reportId = (await db.query('SELECT id FROM reports WHERE target_id=$1',[target])).rows[0].id;
  const change = async (hidden:boolean) => (await api.put('/api/admin/reports/'+reportId+'/content')
    .set(admin.auth).send({hidden,reason:'x'}).expect(200)).body.report;
  const hidden = await change(true);
  expect(hidden.contentState).toBe('hidden');
  for (const who of [asker,writer,other]) {
    expect((await api.get(path).set(who.auth).expect(200)).text).not.toContain(target);
    expect((await api.get(available).set(who.auth).expect(200)).text).not.toContain(input.questionId);
    await api.delete(answers+answerId).set(who.auth).expect(404);
    await report(who,false).expect(404);
    if (q) {
      for (const req of [api.get(url).set(who.auth),api.delete(url).set(who.auth),accept(who),reply(who),report(who)])
        expect((await req.expect(404)).body.code).toBe('QUESTION_NOT_FOUND');
    } else {
      expect((await api.get(url).set(who.auth).expect(200)).body).toMatchObject({question:{acceptedAnswer:null,answerCount:0},answers:[]});
      await accept(who).expect(who===asker?404:403);
    }
  }
  if (q) {
    expect((await api.post(path).set(asker.auth).send(input).expect(409)).body.code).toBe('INVALID_STATE');
    await api.delete('/api/users/me').set(asker.auth).send({password:'password'}).expect(200);
    const rows = (await api.get('/api/admin/reports').set(admin.auth).expect(200)).body.reports;
    expect(rows.find((r:{id:string})=>r.id===reportId)).toEqual(hidden);
  } else {
    expect((await reply().expect(409)).body.code).toBe('ALREADY_ANSWERED');
    await api.delete('/api/users/me').set(writer.auth).send({password:'password'}).expect(200);
  }
  expect((await change(false)).contentState).toBe('visible');
  expect((await api.get(url).set(other.auth).expect(200)).body).toMatchObject({
    question:{id:question.id,acceptedAnswer:null},answers:[{id:answerId,isAccepted:false}]});
});
