import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { setup } from '../../helpers/socket.ts';

test('admin hide retries a conflict with one committed audit line and one notification', async () => {
  const admin = await register(), {host,ids} = await setup(false);
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[admin.user.id]);
  await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
  const messageId = (await host.emitWithAck('chat:send',{...ids,body:'test'})).data.id;
  await api.post('/api/reports').set(admin.auth)
    .send({roomId:ids.roomId,targetType:'message',targetId:messageId,reason:'test'}).expect(201);
  const reportId = (await db.query('SELECT id FROM reports WHERE target_id=$1',[messageId])).rows[0].id;
  const events: unknown[] = [];
  host.on('message:deleted',data=>events.push(data));
  // Sequence values survive rollback. Fail once after the hide, during the audit insert.
  await db.query(`CREATE SEQUENCE attempts055;
    CREATE FUNCTION conflict055() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF nextval('attempts055')=1 THEN RAISE EXCEPTION 'conflict' USING ERRCODE='40P01'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER conflict055 BEFORE INSERT ON admin_actions FOR EACH ROW EXECUTE FUNCTION conflict055()`);
  try {
    await api.put('/api/admin/reports/'+reportId+'/content').set(admin.auth).send({hidden:true,reason:'test'}).expect(200);
    await host.emitWithAck('room:join',ids);
    expect(events).toEqual([{roomId:ids.roomId,messageId}]);
    expect((await db.query('SELECT action FROM admin_actions WHERE report_id=$1',[reportId])).rows)
      .toEqual([{action:'content.hide'}]);
    expect((await db.query('SELECT last_value::int FROM attempts055')).rows[0].last_value).toBe(2);
  } finally { await db.query('DROP FUNCTION conflict055() CASCADE; DROP SEQUENCE attempts055'); }
});
