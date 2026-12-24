import { test, expect, vi } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';
import pg from 'pg';
import { setup, waitFor } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';

async function admin() {
  const a = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[a.user.id]);
  return a;
}
const base = '/api/admin/reports';
test('45 tied reports, fixed query count for 2 and 20, statuses, host list and self exclusion including log', async () => {
  const a = await admin(), b = await admin(), host = await register(), room = await createRoom(host);
  await db.query('DELETE FROM reports');
  const seed = async (n:number) => db.query(`INSERT INTO reports(room_id,target_type,target_id,reported_user_id,reason,created_at)
    SELECT $1,'user',$2,$2,'x','2026-01-01' FROM generate_series(1,$3)`,[room.id,b.user.id,n]);
  const list = async (who=a,query={}) => (await api.get(base).query(query).set(who.auth).expect(200)).body;
  await seed(2);
  await drain();
  async function count() {
    const spy = vi.spyOn(pg.Client.prototype,'query');
    try {
      await list();
      return spy.mock.calls.filter(call=>!/BEGIN|COMMIT|domain_events|pomodoro_cycles|session_participants/i.test(String((call as unknown[])[0]))).length;
    } finally { spy.mockRestore(); }
  }
  const small = await count();
  expect(small).toBeGreaterThan(0);
  await seed(43);
  expect(await count()).toBe(small);
  const ids:string[] = [];
  for (const n of [20,20,5]) {
    const page = await list(a,ids.length ? {before:ids.at(-1)} : {});
    expect(page.hasMore).toBe(n===20);
    expect(page.reports).toHaveLength(n);
    for (const row of page.reports) {
      expect(row).toMatchObject({status:'open',reportedUser:{userId:b.user.id},contentState:null,
        room:{id:room.id,slug:room.slug,title:room.title},handledBy:null,handledAt:null,note:null});
      ids.push(row.id);
    }
  }
  expect(ids).toEqual((await db.query('SELECT id FROM reports ORDER BY id DESC')).rows.map(r=>r.id));
  expect((await list(b)).reports).toEqual([]);
  for (const [status,id] of [['resolved',ids[0]],['dismissed',ids[1]]]) {
    const result = await api.patch(base+'/'+id).set(a.auth).send({status,note:'note'}).expect(200);
    expect(result.body.report).toMatchObject({status,handledBy:{userId:a.user.id},note:'note',handledAt:expect.any(String)});
    expect((await list(a,{status})).reports).toEqual([result.body.report]);
    await api.patch(base+'/'+id).set(b.auth).send({status,note:'x'}).expect(404);
    await api.get(base).query({before:id}).set(b.auth).expect(404);
    expect((await api.get('/api/admin/actions').set(b.auth)).text).not.toContain(id);
  }
  const local = (await api.get('/api/rooms/'+room.id+'/reports').set(host.auth).expect(200)).body.reports;
  expect(local).toHaveLength(45);
  for (const key of ['status','handledBy','note','role']) expect(local[0]).not.toHaveProperty(key);
});

for (const closed of [false,true]) test.each(['message','answer','accepted','question'])(
  'hide, repeat, restore and delete %s closed='+closed, async kind => {
    const a = await admin(), {host,guest,ids,account,both} = await setup();
    const {roomId,sessionId} = ids, path = '/api/rooms/'+roomId;
    const q = kind==='question', body = crypto.randomUUID(), clientMessageId = crypto.randomUUID();
    const questionId = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
      VALUES($1,$2,$3,$4,false) RETURNING id`,[roomId,sessionId,account.user.id,q?body:'why'])).rows[0].id;
    await db.query('INSERT INTO question_votes(question_id,user_id) VALUES($1,$2)',[questionId,a.user.id]);
    await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
    const input = {...ids,body:q?'answer':body,clientMessageId,...(kind==='message'?{}:{questionId})};
    const messageId = (await host.emitWithAck('chat:send',input)).data.id;
    if (q || kind==='accepted') await db.query('UPDATE questions SET accepted_message_id=$2 WHERE id=$1',[questionId,messageId]);
    const type = q?'question':'message', targetId = q?questionId:messageId;
    await api.post('/api/reports').set(a.auth).send({roomId,targetType:type,targetId,reason:'x'}).expect(201);
    const id = (await db.query('SELECT id FROM reports WHERE target_id=$1',[targetId])).rows[0].id;
    const change = (hidden:boolean) => api.put(base+'/'+id+'/content').set(a.auth).send({hidden,reason:'x'});
    if (closed) await api.post(path+'/close').set(account.auth).expect(200);
    const events:string[] = [];
    host.onAny(event=>events.push(event));
    const event = closed ? undefined : both(type+':deleted');
    expect((await change(true).expect(200)).body.report).toMatchObject({content:body,contentState:'hidden'});
    if (event) expect(await event).toEqual({roomId,[type+'Id']:targetId});
    await change(true).expect(200);
    if (!closed) {
      const snapshot = (await host.emitWithAck('room:join',ids)).data;
      for (const data of [snapshot,(await api.get(path+'/messages').set(account.auth).expect(200)).body,
        (await api.post(path+'/join').set(account.auth).expect(200)).body,
        (await api.get('/api/rooms/knowledge-feed').set(account.auth).expect(200)).body])
        expect(JSON.stringify(data)).not.toContain(body);
      if (q) {
        expect(snapshot).toMatchObject({questions:[],myQuestions:{askedIds:[],votedIds:[]},messages:[{questionId:null}]});
        expect((await api.get('/api/sessions/'+sessionId+'/summary').set(account.auth)).body.summary.questions.total).toBe(0);
        expect((await guest.emitWithAck('question:vote',{...ids,questionId,vote:true})).code).toBe('QUESTION_NOT_FOUND');
      } else {
        expect(snapshot.questions[0]).toMatchObject({acceptedAnswer:null,answerCount:0});
        expect((await host.emitWithAck('chat:send',input)).code).toBe('MESSAGE_NOT_FOUND');
      }
    }
    expect((await change(false).expect(200)).body.report.contentState).toBe('visible');
    await change(false).expect(200);
    expect((await db.query('SELECT action FROM admin_actions WHERE report_id=$1 ORDER BY created_at',[id])).rows)
      .toEqual([{action:'content.hide'},{action:'content.restore'}]);
    if (q) {
      expect((await db.query('SELECT accepted_message_id FROM questions WHERE id=$1',[questionId])).rows[0].accepted_message_id).toBeNull();
      expect((await db.query('SELECT 1 FROM question_votes WHERE question_id=$1',[questionId])).rowCount).toBe(0);
      expect((await db.query('SELECT 1 FROM room_messages WHERE question_id=$1',[questionId])).rowCount).toBe(0);
    }
    if (!closed) {
      expect(JSON.stringify((await host.emitWithAck('room:join',ids)).data)).toContain(body);
      expect(events.filter(e=>e===type+':deleted')).toHaveLength(1);
      expect(events.filter(e=>e==='question:updated')).toHaveLength(['answer','accepted'].includes(kind)?1:0);
      await change(true).expect(200);
      expect(await host.emitWithAck(type+':delete',{...ids,[type+'Id']:targetId})).toEqual({ok:true});
      expect(events.filter(e=>e===type+':deleted')).toHaveLength(2);
      await change(false).expect(404);
      expect((await api.get(base).set(a.auth)).body.reports.find((r:{id:string})=>r.id===id).contentState).toBe('gone');
    }
  });
