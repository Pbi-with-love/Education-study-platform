import { test, expect } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { setup } from '../../helpers/socket.ts';

async function snapshot() {
  const {rows} = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  const sql = rows.map(({name})=>'SELECT '+ "'"+name+"' AS t,to_jsonb(r)::text AS line FROM "+name+' r').join(' UNION ALL ');
  return (await db.query(sql+' ORDER BY 1,2')).rows;
}

test('every refusal and every failed audit insert preserves every row and emits nothing', async () => {
  const {host,account,ids} = await setup(false);
  const a = await register(), suspended = await register(), missing = crypto.randomUUID();
  await db.query("UPDATE users SET role=CASE WHEN id=$1 THEN 'admin' ELSE 'user' END",[a.user.id]);
  await db.query("UPDATE users SET status='suspended' WHERE id=$1",[suspended.user.id]);
  const report = async (type:string,id:string,subject=account.user.id) => (await db.query(`INSERT INTO reports
    (room_id,reported_user_id,target_type,target_id,reason) VALUES($1,$2,$3,$4,'test') RETURNING id`,
    [ids.roomId,subject,type,id])).rows[0].id;
  const own = await report('user',a.user.id,a.user.id), person = await report('user',account.user.id);
  const done = await report('user',account.user.id);
  await db.query("UPDATE reports SET status='dismissed',handled_at=clock_timestamp() WHERE id=$1",[done]);
  await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
  const message = (await host.emitWithAck('chat:send',{...ids,body:'test'})).data.id;
  const visible = await report('message',message);
  const hidden = await report('message',(await db.query(`INSERT INTO room_messages(room_id,session_id,body,deleted_at,hidden_at)
    VALUES($1,$2,'test',clock_timestamp(),clock_timestamp()) RETURNING id`,[ids.roomId,ids.sessionId])).rows[0].id);
  const closed = (await db.query(`INSERT INTO study_rooms(title,slug,status,host_user_id)
    VALUES('closed',$1,'archived',$2) RETURNING id`,[crypto.randomUUID(),account.user.id])).rows[0].id;
  const reason = 'test', base = '/api/admin/';
  const role = (id:string,role='admin') => api.patch(base+'users/'+id).set(a.auth).send({reason,role});
  const close = (id:string) => api.post(base+'rooms/'+id+'/close').set(a.auth).send({reason});
  const handle = (id:string,status='resolved') => api.patch(base+'reports/'+id).set(a.auth).send({status,note:reason});
  const hide = (id:string,hidden=true) => api.put(base+'reports/'+id+'/content').set(a.auth).send({hidden,reason});
  const guestId = (await register()).user.id;
  await drain();
  const events:string[] = [];
  host.onAny(event=>events.push(event));
  const goneMessage = await report('message',missing), goneQuestion = await report('question',missing);
  const before = await snapshot();
  for (const [command,code,status] of [
    [role(missing),'USER_NOT_FOUND',404],[role(suspended.user.id),'INVALID_STATE',409],[role(a.user.id,'user'),'LAST_ADMIN',409],
    [close(missing),'ROOM_NOT_FOUND',404],[close(closed),'ROOM_CLOSED',409],[handle(done),'REPORT_HANDLED',409],
    [handle(own),'REPORT_NOT_FOUND',404],[hide(own),'REPORT_NOT_FOUND',404],[handle(missing),'REPORT_NOT_FOUND',404],
    [hide(missing),'REPORT_NOT_FOUND',404],[hide(person),'INVALID_INPUT',400],
    [hide(goneMessage),'MESSAGE_NOT_FOUND',404],[hide(goneQuestion,false),'QUESTION_NOT_FOUND',404],
  ] as const) {
    expect((await command.expect(status)).body.code).toBe(code);
    expect(await snapshot()).toEqual(before);
  }
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[account.user.id]);
  const baseline = await snapshot();
  await db.query(`CREATE FUNCTION refuse055() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'blocked'; END $$;
    CREATE TRIGGER refuse055 BEFORE INSERT ON admin_actions FOR EACH ROW EXECUTE FUNCTION refuse055()`);
  try {
    for (const cmd of [handle(person),handle(person,'dismissed'),hide(visible),hide(hidden,false),
      close(ids.roomId),role(account.user.id,'user'),role(guestId)]) {
      await cmd.expect(500);
      expect(await snapshot()).toEqual(baseline);
    }
    await host.emitWithAck('room:join',ids);
    expect(events.filter(e=>/deleted|closed|question:updated/.test(e))).toEqual([]);
  } finally { await db.query('DROP FUNCTION refuse055() CASCADE'); }
});
