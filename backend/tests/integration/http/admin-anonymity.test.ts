import { test, expect } from 'vitest';
import { api, db, register, createRoom } from '../../helpers/fixtures.ts';

test.each([true,false])('anonymous swap and scan, deleting the asker while hidden=%s', async hidden => {
  const admin = await register(), host = await register(), reporter = await register();
  const members = [await register(),await register()], room = await createRoom(host);
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[admin.user.id]);
  for (const member of members) {
    await api.post('/api/rooms/'+room.id+'/join').set(member.auth).expect(200);
    await db.query('UPDATE user_profiles SET display_name=$2 WHERE user_id=$1',[member.user.id,member.user.username]);
  }
  async function run(asker: typeof admin) {
    const targetId = (await db.query(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
      VALUES($1,$2,$3,'why',true) RETURNING id`,[room.id,room.activeSessionId,asker.user.id])).rows[0].id;
    await api.post('/api/reports').set(reporter.auth).send({roomId:room.id,targetType:'question',targetId,reason:'x'}).expect(201);
    const list = async () => (await api.get('/api/admin/reports').set(admin.auth).expect(200)).body.reports
      .find((r:{targetId:string})=>r.targetId===targetId);
    const first = await list();
    expect(first).toMatchObject({reportedUser:null,isAnonymous:true,contentState:'visible'});
    const path = '/api/admin/reports/'+first.id;
    const change = async (value:boolean) => (await api.put(path+'/content').set(admin.auth)
      .send({hidden:value,reason:'x'}).expect(200)).body;
    const outputs = [first,await change(true)];
    if (!hidden) outputs.push(await change(false));
    await api.delete('/api/users/me').set(asker.auth).send({password:'password'}).expect(200);
    expect(await list()).toMatchObject({reportedUser:null,contentState:hidden?'hidden':'visible'});
    outputs.push(await list());
    if (hidden) outputs.push(await change(false));
    outputs.push((await api.patch(path).set(admin.auth).send({status:'resolved',note:'x'}).expect(200)).body);
    const actions = (await api.get('/api/admin/actions').set(admin.auth)).body.actions
      .filter((r:{reportId:string})=>r.reportId===first.id);
    expect(actions).toHaveLength(3);
    outputs.push(actions);
    const raw = JSON.stringify(outputs);
    for (const who of [reporter,...members]) for (const secret of [who.user.id,who.user.username,who.user.email,who.user.avatarUrl,who.token])
      expect(raw).not.toContain(secret);
    return JSON.stringify(outputs,(key,value)=>key==='id' || key==='createdAt' || key==='handledAt' ? '*' : value)
      .replaceAll(first.id,'REPORT').replaceAll(targetId,'QUESTION');
  }
  expect(await run(members[0])).toBe(await run(members[1]));
});
