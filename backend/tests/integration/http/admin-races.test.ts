import { test, expect, vi } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { setup } from '../../helpers/socket.ts';

async function waiting(count: number) {
  await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
    WHERE datname=current_database() AND wait_event_type='Lock'`)).rowCount).toBeGreaterThanOrEqual(count), {timeout: 10000});
}

test.each(['self','delete','mutual','report','hide'])('held locks serialize %s', async mode => {
  const a = await register(), b = await register(), {account,host,ids} = await setup(false);
  await db.query("UPDATE users SET role=CASE WHEN id=ANY($1) THEN 'admin' ELSE 'user' END",[[a.user.id,b.user.id]]);
  await host.emitWithAck('room:phase:set',{...ids,phase:'DISCUSSION'});
  const messageId = (await host.emitWithAck('chat:send',{...ids,body:'test'})).data.id;
  const report = (await db.query(`INSERT INTO reports(room_id,reporter_user_id,reported_user_id,target_type,target_id,reason)
    VALUES($1,$2,$3,'message',$4,'test') RETURNING id`,[ids.roomId,a.user.id,account.user.id,messageId])).rows[0].id;
  const revoke = (actor: typeof a,target: typeof a) => api.patch('/api/admin/users/'+target.user.id)
    .set(actor.auth).send({role:'user',reason:'test'});
  const path = '/api/admin/reports/'+report;
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    if (mode === 'report') await lock.query('SELECT id FROM reports WHERE id=$1 FOR UPDATE',[report]);
    else if (mode === 'hide') await lock.query('SELECT id FROM study_rooms WHERE id=$1 FOR UPDATE',[ids.roomId]);
    else await lock.query('SELECT id FROM users WHERE id=ANY($1) FOR UPDATE',[[a.user.id,b.user.id]]);
    const first = (mode === 'report' ? api.patch(path).set(a.auth).send({status:'resolved',note:'a'}) :
      mode === 'hide' ? api.put(path+'/content').set(a.auth).send({hidden:true,reason:'x'}) :
      revoke(a,mode === 'mutual' ? b : a)).then(r=>r);
    await waiting(1);
    const second = mode === 'hide' ? host.emitWithAck('message:delete',{...ids,messageId}) :
      (mode === 'report' ? api.patch(path).set(b.auth).send({status:'dismissed',note:'b'}) :
        mode === 'delete' ? api.delete('/api/users/me').set(b.auth).send({password:'password'}) :
        revoke(b,mode === 'mutual' ? a : b)).then(r=>r);
    await waiting(2);
    await lock.query('COMMIT');
    const [one,two] = await Promise.all([first,second]);
    if (mode === 'hide') {
      expect(two.ok).toBe(true);
      expect([200,404]).toContain(one.status);
      await api.put(path+'/content').set(a.auth).send({hidden:false,reason:'test'}).expect(404);
    } else {
      expect([one.status,two.status].sort()).toEqual([200,mode === 'mutual' ? 403 : 409]);
      expect([one.body.code,two.body.code]).toContain(mode === 'report' ? 'REPORT_HANDLED' :
        mode === 'mutual' ? 'NOT_ADMIN' : 'LAST_ADMIN');
      if (mode === 'report') expect((await db.query('SELECT id FROM admin_actions WHERE report_id=$1',[report])).rowCount).toBe(1);
      else expect((await db.query("SELECT id FROM users WHERE role='admin'")).rowCount).toBe(1);
    }
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
});
