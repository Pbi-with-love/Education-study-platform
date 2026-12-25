import { test, expect } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';

async function absent(id: string) {
  const tables = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public'");
  for (const {name} of tables.rows)
    expect((await db.query('SELECT 1 FROM '+name+' t WHERE to_jsonb(t)::text LIKE $1',['%'+id+'%'])).rowCount,name).toBe(0);
}

test('last admin checks password first, own export and actor, handler and target erasure', async () => {
  const a = await register(), b = await register(), host = await register(), room = await createRoom(host);
  await db.query("UPDATE users SET role=CASE WHEN id=$1 THEN 'admin' ELSE 'user' END",[a.user.id]);
  const remove = (who: typeof a,password='password') => api.delete('/api/users/me').set(who.auth).send({password});
  expect((await remove(a,'bad').expect(403)).body.code).toBe('WRONG_PASSWORD');
  expect((await remove(a).expect(409)).body.code).toBe('LAST_ADMIN');
  const role = (who: typeof a,target: typeof a,value: string) => api.patch('/api/admin/users/'+target.user.id)
    .set(who.auth).send({role:value,reason:'secret'});
  await role(a,b,'admin').expect(200);
  await role(a,b,'admin').expect(200);
  const report = (await db.query(`INSERT INTO reports(room_id,reported_user_id,target_type,target_id,reason)
    VALUES($1,$2,'user',$2,'private') RETURNING id`,[room.id,host.user.id])).rows[0].id;
  await api.patch('/api/admin/reports/'+report).set(a.auth).send({status:'resolved',note:'secret'}).expect(200);
  const data = (await api.get('/api/users/me/export').set(a.auth).expect(200)).body;
  expect(data.identity.role).toBe('admin');
  expect(data.moderation.actions).toHaveLength(2);
  for (const action of ['report.resolve','role.grant'])
    expect(data.moderation.actions).toContainEqual({action,createdAt:expect.any(String)});
  expect((await api.get('/api/users/me/export').set(host.auth)).text).not.toContain('private');
  await remove(a).expect(200);
  await absent(a.user.id);
  expect((await db.query('SELECT handled_by,status FROM reports WHERE id=$1',[report])).rows)
    .toEqual([{handled_by:null,status:'resolved'}]);
  expect((await db.query('SELECT actor_user_id FROM admin_actions WHERE report_id=$1',[report])).rows)
    .toEqual([{actor_user_id:null}]);
  await role(b,host,'admin').expect(200);
  await role(b,host,'user').expect(200);
  await role(b,host,'user').expect(200);
  await remove(host).expect(200);
  await absent(host.user.id);
  expect((await db.query('SELECT target_user_id,target_id FROM admin_actions WHERE actor_user_id=$1',[b.user.id])).rows)
    .toEqual(Array(2).fill({target_user_id:null,target_id:null}));
});
