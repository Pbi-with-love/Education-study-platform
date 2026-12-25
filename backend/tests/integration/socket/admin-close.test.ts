import { test, expect } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { setup } from '../../helpers/socket.ts';

test.each([true,false])('everyone sees the close, admin=%s', async admin => {
  const {account,ids,both} = await setup();
  const who = await register();
  await db.query("UPDATE users SET role='admin' WHERE id=$1",[who.user.id]);
  const event = both('room:closed');
  await api.post((admin ? '/api/admin' : '/api')+'/rooms/'+ids.roomId+'/close')
    .set(admin ? who.auth : account.auth).send(admin ? {reason:'test'} : {}).expect(200);
  expect(await event).toEqual({roomId:ids.roomId,closedByUserId:admin ? null : account.user.id,
    message:admin ? 'An admin has closed this room.' : 'The room host has closed this room.'});
  expect((await db.query('SELECT id FROM admin_actions WHERE target_id=$1',[ids.roomId])).rowCount).toBe(admin ? 1 : 0);
});
