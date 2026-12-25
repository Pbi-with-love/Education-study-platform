import pg from 'pg';
import { expect, test, vi } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl } from '../../helpers/groups.ts';

/** Runs `gone` right after the next read of a group's members, as a deletion between two reads would. */
async function afterMembers<T>(gone: () => Promise<unknown>, work: () => PromiseLike<T>) {
  const real = pg.Pool.prototype.query;
  let done = false;
  const spy = vi.spyOn(pg.Pool.prototype, 'query').mockImplementation(async function (this: pg.Pool, ...args: unknown[]) {
    const result = await Reflect.apply(real, this, args);
    if (!done && typeof args[0] === 'string' && /FROM group_members m/.test(args[0])) {
      done = true;
      await gone();
    }
    return result;
  });
  try {
    return await work();
  } finally {
    spy.mockRestore();
    expect(done).toBe(true);
  }
}

test('a member whose account goes between two reads is left out of the group', async () => {
  const owner = await register(), group = await createGroup(owner), member = await addMember(group.id, owner);
  const res = await afterMembers(() => db.query('DELETE FROM user_profiles WHERE user_id=$1', [member.user.id]),
    () => api.get(gurl(group.id)).set(owner.auth));
  expect(res.status).toBe(200);
  expect(res.body.group.members.map((m: { userId: string }) => m.userId)).toEqual([owner.user.id]);
});

test('a group deleted between two reads of its week is not found', async () => {
  const owner = await register(), group = await createGroup(owner);
  const res = await afterMembers(() => db.query('DELETE FROM study_groups WHERE id=$1', [group.id]),
    () => api.get(gurl(group.id, '/week')).set(owner.auth));
  expect([res.status, res.body.code]).toEqual([404, 'GROUP_NOT_FOUND']);
});
