import { test, expect } from 'vitest';
import { api, db, register, createRoom, iso } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';

async function snapshot() {
  const {rows} = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  const sql = rows.map(({name})=>'SELECT '+ "'"+name+"' AS t,to_jsonb(r)::text AS line FROM "+name+' r').join(' UNION ALL ');
  return (await db.query(sql+' ORDER BY 1,2')).rows;
}

const reason = 'confidential';
const until = '2099-02-01T00:00:00.000Z';
const path = (id:string) => '/api/admin/users/'+id+'/suspension';
async function fixture() {
  const admin = await register(), user = await register(), id = user.user.id;
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[admin.user.id]);
  const put = (end:string|null, extra={}) => api.put(path(id)).set(admin.auth).send({reason,until:end,...extra});
  const lift = () => api.delete(path(id)).set(admin.auth).send({reason});
  const grant = () => api.patch('/api/admin/users/'+id).set(admin.auth).send({role:'admin',reason});
  const expire = () => db.query("UPDATE users SET suspended_until=clock_timestamp()-interval '1 second' WHERE id=$1",[id]);
  const list = async () => (await api.get('/api/admin/users?suspended=true').set(admin.auth).expect(200)).body.users;
  return {admin,user,id,put,lift,grant,expire,list};
}

test('timed, replaced, indefinite, lifted, idempotent and exported', async () => {
  const {admin,user,id,put,lift,list} = await fixture();
  const room = await createRoom(user);
  const other = await register();
  const reportId = (await db.query(`INSERT INTO reports(room_id,reported_user_id,target_type,target_id,reason)
    VALUES($1,$2,'user',$2,'why') RETURNING id`,[room.id,other.user.id])).rows[0].id;
  const before = (await api.get('/api/rooms/'+room.id+'/preview').set(other.auth)).body.preview;
  const row = (await put(until,{reportId}).expect(200)).body.user;
  expect(row).toEqual({person:expect.objectContaining({userId:id}),createdAt:iso,role:'user',suspension:{until}});
  expect(await list()).toContainEqual(row);
  expect((await api.get('/api/rooms/'+room.id+'/preview').set(other.auth)).body.preview).toMatchObject({
    hostName:before.hostName,visibility:before.visibility,title:before.title});
  await put(until).expect(200);
  const later = '2099-03-01T00:00:00.000Z';
  expect((await put(later).expect(200)).body.user.suspension).toEqual({until:later});
  expect((await put(null).expect(200)).body.user.suspension).toEqual({until:null});
  await put(null).expect(200);
  expect((await api.get('/api/auth/me').set(user.auth).expect(403)).body.until).toBeNull();
  expect((await lift().expect(200)).body.user.suspension).toBeNull();
  await lift().expect(200);
  const actions = (await api.get('/api/admin/actions').set(admin.auth)).body.actions
    .filter((r:{targetUser?:{userId:string}})=>r.targetUser?.userId===id).reverse();
  expect(actions).toMatchObject([{action:'user.suspend',expiresAt:until,reason,reportId},
    {action:'user.suspend',expiresAt:later},{action:'user.suspend',expiresAt:null},{action:'user.lift',expiresAt:null}]);
  const data = (await api.get('/api/users/me/export').set(user.auth).expect(200)).body;
  expect(data.moderation.suspensions).toEqual(actions.map(({action,createdAt,expiresAt}:Record<string,string|null>)=>
    ({action,createdAt,expiresAt})));
  await api.delete('/api/users/me').set(user.auth).send({password:'password'}).expect(200);
  expect((await db.query('SELECT id FROM admin_actions WHERE target_user_id=$1',[id])).rowCount).toBe(0);
});

test('password privacy, login limit, all authenticated routes and same refresh cookie after expiry', async () => {
  const {user,put,lift,grant,expire,list,id} = await fixture();
  const cookie = user.res.headers['set-cookie'][0].split(';')[0];
  const refresh = () => api.post('/api/auth/refresh').set('Cookie',cookie);
  await put(until).expect(200);
  const denied = {ok:false,code:'SUSPENDED',message:'This account is suspended.',until};
  const login = (password='password') => api.post('/api/auth/login').send({email:user.credentials.email,password});
  expect((await login('wrong').expect(401)).body.code).toBe('INVALID_CREDENTIALS');
  for (let i=0;i<11;i++) expect((await login().expect(403)).body).toEqual(denied);
  for (const url of ['auth/me','topics','rooms','sessions/bad/summary','users/profile','users/me/export','admin/actions','invites/bad'])
    expect((await api.get('/api/'+url).set(user.auth).expect(403)).body).toEqual(denied);
  for (const cmd of [api.delete('/api/users/me'),api.post('/api/reports'),api.put('/api/users/profile')])
    expect((await cmd.set(user.auth).expect(403)).body).toEqual(denied);
  const result = await refresh().expect(403);
  expect(result.body).toEqual(denied);
  expect(result.headers['set-cookie']).toBeUndefined();
  expect((await grant().expect(409)).body.code).toBe('INVALID_STATE');
  await expire();
  expect(await list()).not.toContainEqual(expect.objectContaining({person:expect.objectContaining({userId:id})}));
  await refresh().expect(200);
  await login().expect(200);
  await api.get('/api/auth/me').set(user.auth).expect(200);
  await lift().expect(200);
  expect((await db.query("SELECT id FROM admin_actions WHERE target_user_id=$1 AND action='user.lift'",[id])).rowCount).toBe(0);
  expect((await grant().expect(200)).body.user).toMatchObject({role:'admin',suspension:null});
});

test('refusals preserve every row and anonymous report guesses are byte identical', async () => {
  const {admin,user,id,put,lift,grant} = await fixture(), other = await register(), missing = crypto.randomUUID();
  const room = await createRoom(user);
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[other.user.id]);
  const reportId = (await db.query(`INSERT INTO reports(room_id,reported_user_id,target_type,target_id,reason,is_anonymous)
    VALUES($1,$2,'question',uuid_generate_v4(),'secret',true) RETURNING id`,[room.id,id])).rows[0].id;
  const request = (target:string,extra={}) => api.put(path(target)).set(admin.auth).send({reason,until,...extra});
  await drain();
  const before = await snapshot();
  const guesses = [];
  for (const target of [id,other.user.id,missing,admin.user.id]) {
    guesses.push((await request(target,{reportId}).expect(400)).text);
    expect(await snapshot()).toEqual(before);
  }
  expect(new Set(guesses).size).toBe(1);
  for (const [command,status,code] of [
    [request(admin.user.id),403,'INVALID_TARGET'],[request(other.user.id),403,'INVALID_TARGET'],
    [request(missing),404,'USER_NOT_FOUND'],[put(null,{reportId:missing}),404,'REPORT_NOT_FOUND'],
    [api.delete(path(missing)).set(admin.auth).send({reason}),404,'USER_NOT_FOUND'],
    [put('bad'),400,'INVALID_INPUT'],[put('2000-01-01T00:00:00Z'),400,'INVALID_INPUT'],
    [put(null,{reason:' '}),400,'INVALID_INPUT'],[put(null,{reason:'x'.repeat(501)}),400,'INVALID_INPUT'],
    [api.delete(path(id)).set(admin.auth).send({reason:''}),400,'INVALID_INPUT'],
  ] as const) {
    expect((await command.expect(status)).body.code).toBe(code);
    expect(await snapshot()).toEqual(before);
  }
  await expect(db.query('UPDATE users SET suspended_until=clock_timestamp() WHERE id=$1',[id])).rejects.toMatchObject({code:'23514'});
  await put(null).expect(200);
  await drain();
  const suspended = await snapshot();
  await grant().expect(409);
  expect(await snapshot()).toEqual(suspended);
  await lift().expect(200);
});

test('audit failure rolls back entry, suspension and lift', async () => {
  const {admin,user,put,lift} = await fixture(), room = await createRoom(user);
  await drain();
  const before = await snapshot();
  await db.query(`CREATE FUNCTION refuse055b() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'blocked'; END $$;
    CREATE TRIGGER refuse055b BEFORE INSERT ON admin_actions FOR EACH ROW EXECUTE FUNCTION refuse055b()`);
  try {
    await put(null).expect(500);
    await api.post('/api/admin/rooms/'+room.id+'/entry').set(admin.auth).send({reason}).expect(500);
    expect(await snapshot()).toEqual(before);
    await db.query("UPDATE users SET status='suspended' WHERE id=$1",[user.user.id]);
    const suspended = await snapshot();
    await lift().expect(500);
    expect(await snapshot()).toEqual(suspended);
  } finally { await db.query('DROP FUNCTION refuse055b() CASCADE'); }
});
