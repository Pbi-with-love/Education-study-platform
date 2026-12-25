import { expect, test } from 'vitest';
import { api, db, register, iso } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { addMember, createGroup, gurl, invite, linkFor, roster, state, type Account } from '../../helpers/groups.ts';

const remove = (who: Account) => api.delete('/api/users/me').set(who.auth).send({ password: 'password' });
async function changes(who: Account) {
  const socket = await connect(who.token);
  const seen: { groupId: string }[] = [];
  socket.on('group:changed', payload => seen.push(payload));
  return async () => {
    await socket.emitWithAck('room:leave', {});
    return seen.map(event => event.groupId).sort();
  };
}

test('an owned group goes to the longest moderator, else the longest member, else it is deleted', async () => {
  const owner = await register(), invited = await register();
  const a = await createGroup(owner, 'a'), b = await createGroup(owner, 'b'), c = await createGroup(owner, 'c');
  const early = await addMember(a.id, owner), mod = await addMember(a.id, owner, 'moderator');
  const later = await addMember(a.id, owner, 'moderator');
  const first = await addMember(b.id, owner), second = await addMember(b.id, owner);
  await invite(c.id, owner, invited.credentials.username).expect(201);
  const host = await register(), d = await createGroup(host, 'd');
  await invite(d.id, host, owner.credentials.username).expect(201);
  const read = await Promise.all([mod, first, invited, host].map(changes));
  await remove(owner).expect(200);
  expect(await roster(a.id)).toEqual({ [mod.user.id]: 'owner', [early.user.id]: 'member', [later.user.id]: 'moderator' });
  expect((await db.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [a.id, mod.user.id])).rows)
    .toEqual([{ role: 'member' }]);
  expect(await roster(b.id)).toEqual({ [first.user.id]: 'owner', [second.user.id]: 'member' });
  expect(await state(c.id)).toEqual({ group: [], members: [], invitations: [] });
  expect((await state(d.id)).invitations).toEqual([]);
  expect(await Promise.all(read.map(run => run()))).toEqual([[a.id], [b.id], [c.id], [d.id]]);
});

test('a member who deletes the account leaves the group, and the others hear of it', async () => {
  const owner = await register(), group = await createGroup(owner);
  const member = await addMember(group.id, owner);
  const read = await changes(owner);
  await remove(member).expect(200);
  expect(await roster(group.id)).toEqual({ [owner.user.id]: 'owner' });
  expect(await read()).toEqual([group.id]);
});

test('export: my groups and invitations, with no other person and no code', async () => {
  const me = await register(), other = await register();
  const host = await register(), group = await createGroup(host, 'mine');
  await api.post(gurl(group.id, '/join')).set(me.auth).send({ inviteCode: await linkFor(group.id, host) }).expect(200);
  await api.patch(gurl(group.id, '/members/' + me.user.id)).set(host.auth).send({ role: 'moderator' }).expect(200);
  const code = await linkFor(group.id, me);
  await invite(group.id, me, other.credentials.username).expect(201);
  const second = await createGroup(other, 'theirs');
  await invite(second.id, other, me.credentials.username).expect(201);
  const own = await createGroup(me, 'own');
  const { body, text } = await api.get('/api/users/me/export').set(me.auth).expect(200);
  expect(body.groups).toEqual({
    memberships: [{ id: group.id, name: 'mine', role: 'moderator', joinedAt: iso },
      { id: own.id, name: 'own', role: 'owner', joinedAt: iso }],
    invitations: [{ groupId: second.id, name: 'theirs', createdAt: iso }],
  });
  for (const who of [host, other])
    for (const secret of [who.user.id, who.user.username]) expect(text.includes(secret)).toBe(false);
  expect(text.includes(code)).toBe(false);
});

test('no column of any table keeps the deleted user', async () => {
  const me = await register(), other = await register(), mine = await createGroup(me), theirs = await createGroup(other);
  await addMember(mine.id, me);
  await api.post(gurl(theirs.id, '/join')).set(me.auth).send({ inviteCode: await linkFor(theirs.id, other) }).expect(200);
  await api.patch(gurl(theirs.id, '/members/' + me.user.id)).set(other.auth).send({ role: 'moderator' }).expect(200);
  const invited = await register();
  await invite(theirs.id, me, invited.credentials.username).expect(201);
  const third = await register(), extra = await createGroup(third);
  await invite(extra.id, third, me.credentials.username).expect(201);
  await remove(me).expect(200);
  const { rows } = await db.query("SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname='public'");
  for (const { name } of rows) {
    const all = JSON.stringify((await db.query('SELECT to_jsonb(t)::text AS line FROM ' + name + ' t')).rows);
    for (const value of [me.user.id, me.credentials.email, me.credentials.username])
      expect(all.includes(value), name).toBe(false);
  }
});

test('a failed deletion keeps the groups', async () => {
  const me = await register(), group = await createGroup(me);
  await addMember(group.id, me);
  const before = await state(group.id);
  await db.query(`CREATE FUNCTION abort032() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'abort'; END $$;
    CREATE TRIGGER abort032 BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION abort032()`);
  try {
    await remove(me).expect(500);
    expect(await state(group.id)).toEqual(before);
  } finally { await db.query('DROP FUNCTION abort032() CASCADE'); }
});

test('the database itself refuses to lose an owner', async () => {
  const me = await register();
  await createGroup(me);
  await expect(db.query('DELETE FROM users WHERE id=$1', [me.user.id])).rejects.toMatchObject({ code: '23503' });
});

test('an account deleted while joining the group of another does not stay in it', async () => {
  const owner = await register(), me = await register(), group = await createGroup(owner);
  const code = await linkFor(group.id, owner);
  const [joined] = await Promise.all([
    api.post(gurl(group.id, '/join')).set(me.auth).send({ inviteCode: code }).then(res => res),
    remove(me).expect(200),
  ]);
  expect([200, 401, 404, 500]).toContain(joined.status);
  expect(await roster(group.id)).toEqual({ [owner.user.id]: 'owner' });
});
