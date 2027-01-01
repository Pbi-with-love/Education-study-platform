import { expect, test } from 'vitest';
import { api, createRoom, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';

async function counts() {
  const tables = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public' AND tablename<>'admin_actions' ORDER BY tablename");
  return (await db.query(tables.rows.map(({ name }) => `SELECT count(*) FROM ${name}`).join(' UNION ALL '))).rows;
}

type Account = Awaited<ReturnType<typeof register>>;
async function admin() {
  const who = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[who.user.id]);
  return who;
}
const pass = (who:Account,id:string,reason='review') => api.post('/api/admin/rooms/'+id+'/entry').set(who.auth).send({reason});

async function four(who:Account,roomId:string,code:string|null,inviteCode?:string) {
  const base = '/api/rooms/'+roomId;
  const preview = await api.get(base+'/preview').query({inviteCode}).set(who.auth);
  if (code==='ROOM_NOT_FOUND') expect(preview.body.code).toBe(code);
  else {
    expect(preview.body.silent).toEqual({allowed:!code,code});
    expect(preview.body.preview).toEqual(code ? null : expect.objectContaining({title:'Graphs'}));
  }
  const tab = await connect(who.token);
  for (const result of [
    (await api.post(base+'/join').set(who.auth).send({silent:true,inviteCode})).body,
    (await api.get(base+'/messages').set(who.auth).query({inviteCode})).body,
    await tab.timeout(5000).emitWithAck('room:join',{roomId,lurk:true,inviteCode}),
  ]) expect(result).toMatchObject(code ? {ok:false,code} : {ok:true});
  tab.disconnect();
}

test.each(['private','unlisted','banned','public','full','closed'])('four routes and pass scope in %s', async mode => {
  const a = await admin(), b = await admin(), host = await register(), ordinary = await register();
  const visibility = ['private','unlisted'].includes(mode) ? mode : 'public';
  const room = await createRoom(host,undefined,{visibility:mode==='unlisted' ? 'private' : visibility,maxCapacity:2}), id = room.id;
  if (mode==='unlisted') await db.query("UPDATE study_rooms SET visibility='unlisted' WHERE id=$1",[id]);
  const other = await createRoom(await register());
  if (mode==='banned') await db.query("INSERT INTO room_members(room_id,user_id,member_status) VALUES($1,$2,'banned')",[id,a.user.id]);
  if (mode==='full') await api.post('/api/rooms/'+id+'/join').set(ordinary.auth).expect(200);
  if (mode==='closed') {
    await pass(a,id).expect(201);
    await api.post('/api/rooms/'+id+'/close').set(host.auth).expect(200);
  }
  await drain();
  const before = await counts();
  const denial = mode==='closed' ? 'ROOM_CLOSED' : mode==='banned' ? 'BANNED' : visibility==='public' ? null : 'INVITE_REQUIRED';
  await four(a,id,denial);
  if (mode==='closed') {
    expect((await pass(a,id).expect(409)).body.code).toBe('ROOM_CLOSED');
  } else {
    await pass(a,other.id).expect(201);
    await four(a,id,denial);
    await pass(b,id).expect(201);
    await four(a,id,denial);
    if (visibility!=='public') await four(a,id,'INVITE_INVALID','invalid');
    const {body} = await pass(a,id).expect(201);
    const log = await db.query(`SELECT reason,action,expires_at,extract(epoch FROM expires_at-created_at)::float8 AS seconds
      FROM admin_actions WHERE actor_user_id=$1 AND target_id=$2`,[a.user.id,id]);
    expect(log.rows).toEqual([{action:'room.enter',reason:'review',expires_at:expect.any(Date),seconds:expect.closeTo(7200,1)}]);
    expect(body).toEqual({ok:true,slug:room.slug,expiresAt:log.rows[0].expires_at.toISOString()});
    await four(a,id,null);
    if (visibility!=='public') {
      await four(a,id,null,'invalid');
      const report = await api.post('/api/reports').set(a.auth).send({roomId:id,targetId:host.user.id,targetType:'user',reason:'test'});
      expect(report.body.code).toBe('INVITE_REQUIRED');
      await db.query(`INSERT INTO admin_actions(actor_user_id,target_id,action,target_type,reason,expires_at)
        VALUES($1,$2,'room.enter','room','test',clock_timestamp()+interval '1 hour')`,[ordinary.user.id,id]);
      await four(ordinary,id,'INVITE_REQUIRED');
    }
    const visible = mode==='full' ? 'ROOM_FULL' : denial;
    if (visible) {
      expect((await api.post('/api/rooms/'+id+'/join').set(a.auth).send({silent:false})).body.code).toBe(visible);
      const socket = await connect(a.token);
      expect(await socket.timeout(5000).emitWithAck('room:join',{roomId:id})).toMatchObject({code:visible});
    }
    await db.query('UPDATE admin_actions SET expires_at=clock_timestamp() WHERE actor_user_id=$1 AND target_id=$2',[a.user.id,id]);
    await four(a,id,denial);
  }
  await drain();
  expect(await counts()).toEqual(before);
});

test('missing room and invalid pass reasons write nothing', async () => {
  const a = await admin(), id = crypto.randomUUID(), room = await createRoom(a);
  await four(a,id,'ROOM_NOT_FOUND');
  expect((await pass(a,id).expect(404)).body.code).toBe('ROOM_NOT_FOUND');
  await pass(a,room.id,' ').expect(400);
  await pass(a,room.id,'x'.repeat(501)).expect(400);
  expect((await db.query('SELECT id FROM admin_actions WHERE actor_user_id=$1',[a.user.id])).rowCount).toBe(0);
});

test('taking the admin role away ends the live passes for good', async () => {
  const a = await admin(), other = await admin(), room = await createRoom(await register(), undefined, { visibility: 'private' });
  await pass(a,room.id).expect(201);
  await pass(other,room.id).expect(201);
  const role = (value: string) => api.patch('/api/admin/users/'+a.user.id).set(other.auth)
    .send({role:value,reason:'test'}).expect(200);
  await role('user');
  await role('admin');
  await four(a,room.id,'INVITE_REQUIRED');
  await four(other,room.id,null);
});
