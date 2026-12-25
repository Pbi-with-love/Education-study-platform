import { createGroup, gurl } from '../../helpers/groups.ts';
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

test('own export, deleted users, accepted stays and removed erased, all columns', async () => {
  const {asker,writer,other,url,id,reply} = await setup();
  await db.query('UPDATE board_questions SET is_anonymous=false WHERE id=$1',[id]);
  const answerId = (await reply().expect(201)).body.answer.id;
  await api.put(url+'/accepted').set(asker.auth).send({answerId}).expect(200);
  const removed = (await reply(other).expect(201)).body.answer.id;
  await api.delete(answers+removed).set(asker.auth).expect(200);
  const data = async (who=asker) => (await api.get('/api/users/me/export').set(who.auth).expect(200)).body.discussion;
  expect(await data()).toMatchObject({boardQuestions:[{body:'secret',createdAt:expect.any(String)}],boardAnswers:[]});
  for (const who of [writer,other]) {
    const mine = await data(who);
    expect(mine).toMatchObject({boardQuestions:[],boardAnswers:[{body:'reply',createdAt:expect.any(String)}]});
    expect(JSON.stringify(mine)).not.toMatch(/removed|hidden|secret/i);
  }
  for (const who of [other,writer,asker]) {
    await api.delete('/api/users/me').set(who.auth).send({password:'password'}).expect(200);
    const tables = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public'");
    for (const {name} of tables.rows) {
      const rows = await db.query('SELECT 1 FROM '+name+' t WHERE to_jsonb(t)::text LIKE ANY($1)',[
        [who.user.id,who.credentials.username].map(x=>'%'+x+'%')]);
      expect(rows.rowCount,name).toBe(0);
    }
  }
  expect((await db.query('SELECT 1 FROM board_answers WHERE id=$1',[removed])).rowCount).toBe(0);
  const author = {userId:null,displayName:'Deleted user',avatarUrl:null};
  expect((await api.get(url).set((await register()).auth).expect(200)).body.question)
    .toMatchObject({author,acceptedAnswer:{id:answerId,author,isAccepted:true}});
});

test('group, room and source may disappear', async () => {
  const {asker,url,id,other} = await setup(), group = await createGroup(asker);
  const room = (await api.post(gurl(group.id,'/room')).set(asker.auth).expect(201)).body.room;
  const sid = (await api.post('/api/rooms/'+room.id+'/join').set(asker.auth).expect(200)).body.sessionId;
  const source = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
    VALUES($1,$2,$3,'why',true) RETURNING id`,[room.id,sid,asker.user.id])).rows[0].id;
  await db.query('UPDATE board_questions SET question_id=$2 WHERE id=$1',[id,source]);
  const read = async () => (await api.get(url).set(other.auth).expect(200)).body;
  const before = await read();
  await db.query('DELETE FROM study_groups WHERE id=$1',[group.id]);
  expect(await read()).toEqual(before);
  await db.query('DELETE FROM study_rooms WHERE id=$1',[room.id]);
  expect(await read()).toEqual(before);
});

test('suspension does not show on the board: asker and answerer keep name and picture', async () => {
  const {asker,writer,other,url,id,reply} = await setup();
  await reply().expect(201);
  // The shared list is paged; this question's own topic keeps it on the first page.
  const topic = (await db.query('SELECT topic_id FROM board_questions WHERE id=$1',[id])).rows[0].topic_id;
  await db.query("UPDATE users SET status='suspended' WHERE id=ANY($1)",[[asker.user.id,writer.user.id]]);
  const named = (who: typeof asker) => ({userId:who.user.id,displayName:'Ada',avatarUrl:expect.any(String)});
  const read = async () => ({
    detail: (await api.get(url).set(other.auth).expect(200)).body,
    listed: (await api.get(path+'?topicId='+topic).set(other.auth).expect(200)).body.questions.find((q:{id:string})=>q.id===id),
  });
  const anonymous = await read();
  expect(anonymous.detail).toMatchObject({question:{author:null},answers:[{author:named(writer)}]});
  expect(anonymous.listed.author).toBeNull();
  await db.query('UPDATE board_questions SET is_anonymous=false WHERE id=$1',[id]);
  const open = await read();
  expect(open.detail).toMatchObject({question:{author:named(asker)},answers:[{author:named(writer)}]});
  expect(open.listed.author).toEqual(named(asker));
});
