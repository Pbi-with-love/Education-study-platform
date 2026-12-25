import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { errors } from '../../helpers/boot.ts';
import { api, db, register } from '../../helpers/fixtures.ts';
import { createGroup, gurl } from '../../helpers/groups.ts';

/** Runs `work` while every read of a group's members outside a transaction fails. */
async function withoutMembers(work: () => PromiseLike<unknown>) {
  const real = pg.Pool.prototype.query;
  const spy = vi.spyOn(pg.Pool.prototype, 'query').mockImplementation(function (this: pg.Pool, ...args: unknown[]) {
    if (typeof args[0] === 'string' && /FROM group_members/.test(args[0])) return Promise.reject(new Error('read failed'));
    return Reflect.apply(real, this, args);
  });
  try {
    await work();
  } finally {
    spy.mockRestore();
  }
}

test('send, delete and hide answer as usual when the members cannot be read afterwards', async () => {
  const who = await register(), admin = await register(), { id } = await createGroup(who);
  await db.query("UPDATE users SET role='admin' WHERE id=$1", [admin.user.id]);
  const path = gurl(id, '/messages');
  const send = () => api.post(path).set(who.auth).send({ body: 'private words', clientMessageId: crypto.randomUUID() });
  const first = (await send().expect(201)).body.message.id, second = (await send().expect(201)).body.message.id;
  const log = errors();
  await withoutMembers(async () => {
    await send().expect(201);
    await api.delete(path + '/' + first).set(who.auth).expect(200);
  });
  const report = (await db.query(`INSERT INTO reports(group_id,reporter_user_id,reported_user_id,target_type,target_id,reason)
    VALUES($1,$2,$2,'message',$3,'x') RETURNING id`, [id, who.user.id, second])).rows[0].id;
  await withoutMembers(() => api.put('/api/admin/reports/' + report + '/content').set(admin.auth)
    .send({ hidden: true, reason: 'x' }).expect(200));
  expect(log()).toHaveLength(3);
  expect(JSON.stringify(log())).not.toContain('private words');
});
