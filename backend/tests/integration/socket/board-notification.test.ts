import { list, replay, settle, tab } from '../../helpers/notifications.ts';
import { test, expect } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
const path = '/api/board/questions', answers = '/api/board/answers/';
async function setup() {
  const asker = await register(), writer = await register(), other = await register();
  const id = (await db.query(`WITH t AS (INSERT INTO topics(slug,name) VALUES(gen_random_uuid()::text,gen_random_uuid()::text) RETURNING id)
    INSERT INTO board_questions(author_user_id,is_anonymous,topic_id,body) SELECT $1,true,id,'secret' FROM t RETURNING id`,[asker.user.id])).rows[0].id;
  const url = path+'/'+id;
  const reply = (who=writer) => api.post(url+'/answers').set(who.auth).send({body:'reply'});
  return {asker,writer,other,id,url,reply};
}

test('event payload, both tabs only, own answer, replay and withdrawal', async () => {
  const {asker,writer,other,id,url,reply} = await setup();
  const tabs = await Promise.all([asker,asker,writer,other].map(tab));
  await reply(asker).expect(201);
  const answerId = (await reply().expect(201)).body.answer.id;
  await settle(...tabs);
  expect((await db.query("SELECT user_id,payload FROM domain_events WHERE type='board.answered' AND user_id=$1",
    [asker.user.id])).rows).toEqual([{user_id:asker.user.id,payload:{boardQuestionId:id,answerId}}]);
  await replay('board.answered');
  await settle(...tabs);
  for (const t of tabs.slice(0,2)) expect(t.got).toMatchObject([{unread:1,notification:{type:'board_question_answered',
    boardQuestionId:id,actor:{userId:writer.user.id},room:null,group:null,noteId:null,messageId:null,questionId:null}}]);
  for (const t of tabs.slice(2)) expect(t.got).toEqual([]);
  expect((await list(asker)).notifications).toEqual([tabs[0].got[0].notification]);
  await api.delete(url).set(asker.auth).expect(200);
  expect((await list(asker)).notifications).toEqual([]);
});

test.each(['disabled','deleted','orphan'])('no notification when %s', async mode => {
  const {asker,writer,reply,id} = await setup();
  if (mode==='disabled') await api.put('/api/notifications/settings').set(asker.auth).send({board_question_answered:false}).expect(200);
  if (mode==='orphan') await db.query('UPDATE board_questions SET author_user_id=NULL WHERE id=$1',[id]);
  const answerId = (await reply().expect(201)).body.answer.id;
  if (mode==='deleted') {
    await api.delete(answers+answerId).set(writer.auth).expect(200);
    await db.query('DELETE FROM notifications WHERE user_id=$1',[asker.user.id]);
    await replay('board.answered');
  }
  await settle();
  if (mode==='orphan') expect((await db.query("SELECT 1 FROM domain_events WHERE payload->>'answerId'=$1",[answerId])).rowCount).toBe(0);
  expect((await list(asker)).notifications).toEqual([]);
});
