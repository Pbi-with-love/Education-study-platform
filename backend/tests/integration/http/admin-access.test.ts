import { test, expect, vi } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';

async function waiting(count: number) {
  await vi.waitFor(async () => expect((await db.query(`SELECT 1 FROM pg_stat_activity
    WHERE datname=current_database() AND wait_event_type='Lock'`)).rowCount).toBeGreaterThanOrEqual(count), {timeout: 10000});
}

test('gate precedes paths, bad ids, queries and JSON for nobody, user, host, moderator and admin', async () => {
  const host = await register(), mod = await register(), user = await register(), admin = await register();
  const room = await createRoom(host, undefined, { visibility: 'private' });
  await db.query("INSERT INTO room_members(room_id,user_id,role) VALUES($1,$2,'moderator')",[room.id,mod.user.id]);
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[admin.user.id]);
  for (const [verb,path] of [['get','reports?status=x'],['patch','reports/bad'],['put','reports/bad/content'],
    ['get','actions?before=x'],['get','users'],['patch','users/bad'],['get','rooms?page=0'],
    ['put','users/bad/suspension'],['delete','users/bad/suspension'],['post','rooms/bad/entry'],
    ['post','rooms/bad/close'],['get','unknown']] as const) {
    for (const who of [null,user,host,mod,admin]) {
      const request = api[verb]('/api/admin/'+path);
      if (who) request.set(who.auth);
      if (verb !== 'get') request.type('json').send('{');
      const res = await request;
      expect(res.status).toBe(!who ? 401 : who !== admin ? 403 : path === 'unknown' ? 404 : 400);
      if (who && who !== admin) expect(res.body.code).toBe('NOT_ADMIN');
    }
    if (verb !== 'get') await api[verb]('/api/admin/'+path).set(admin.auth).send({reason:'x'}).expect(400);
  }
  for (const path of ['actions','reports','users?role=admin','rooms'])
    await api.get('/api/admin/'+path).set(admin.auth).expect(200);
  expect((await api.get('/api/admin/rooms?q=Graphs').set(admin.auth)).body.rooms).toContainEqual(
    expect.objectContaining({id:room.id,visibility:'private'}));
  const result = await api.get('/api/admin/users?q='+user.user.username.toUpperCase()).set(admin.auth).expect(200);
  expect(result.body.users).toMatchObject([{person:{userId:user.user.id},role:'user',suspension:null}]);
  for (const value of ['email','password',user.token]) expect(result.text).not.toContain(value);
  await api.get('/api/rooms/'+room.id+'/access').set(admin.auth).expect(403);
  await db.query("UPDATE users SET role='user' WHERE id=$1",[admin.user.id]);
  expect((await api.get('/api/admin/actions').set(admin.auth).expect(403)).body.code).toBe('NOT_ADMIN');
});

test('revocation while the command waits on the caller row', async () => {
  const who = await register(), room = await createRoom(who);
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[who.user.id]);
  const lock = await db.connect();
  try {
    await lock.query('BEGIN');
    await lock.query("UPDATE users SET role='user' WHERE id=$1",[who.user.id]);
    const cmd = api.post('/api/admin/rooms/'+room.id+'/close').set(who.auth).send({reason:'test'}).then(r=>r);
    await waiting(1);
    await lock.query('COMMIT');
    expect((await cmd).body.code).toBe('NOT_ADMIN');
    expect((await db.query('SELECT status FROM study_rooms WHERE id=$1',[room.id])).rows[0].status).toBe('active');
  } finally {
    await lock.query('ROLLBACK');
    lock.release();
  }
});

test('role constraints and log paging by tied creation time', async () => {
  const who = await register();
  await expect(db.query("UPDATE users SET role='host' WHERE id=$1",[who.user.id])).rejects.toMatchObject({code:'23514'});
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[who.user.id]);
  await expect(db.query("UPDATE users SET status='suspended' WHERE id=$1",[who.user.id])).rejects.toMatchObject({code:'23514'});
  const rows = (await db.query(`INSERT INTO admin_actions(action,target_type,reason,created_at)
    SELECT 'role.grant','user','test','2090-01-01' FROM generate_series(1,51) RETURNING id`)).rows.map(r=>r.id).sort().reverse();
  const first = (await api.get('/api/admin/actions').set(who.auth).expect(200)).body;
  expect(first.actions[0].expiresAt).toBeNull();
  expect(first.hasMore).toBe(true);
  expect(first.actions.map((r:{id:string})=>r.id)).toEqual(rows.slice(0,50));
  const next = await api.get('/api/admin/actions?before='+rows[49]).set(who.auth).expect(200);
  expect(next.body.actions[0].id).toBe(rows[50]);
  await db.query('DELETE FROM admin_actions WHERE id=ANY($1)',[rows]);
});
