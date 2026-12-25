import { expect, test } from 'vitest';
import { api, db, register, error, iso, str } from '../../helpers/fixtures.ts';
import { addMember, createGroup, gurl, invite, linkFor, roster, state, type Account } from '../../helpers/groups.ts';

const notFound = error('Group not found.', 'GROUP_NOT_FOUND');
const notOwner = error('Only the owner can do this.', 'NOT_OWNER');
const notModerator = error('Only the owner or a moderator can do this.', 'NOT_MODERATOR');
const target = error('You cannot do this to the owner, another moderator or yourself.', 'INVALID_TARGET');
const noMember = error('This user is not a member of the group.', 'MEMBER_NOT_FOUND');
const person = (who: Account) => ({ userId: who.user.id, username: who.user.username,
  displayName: who.user.displayName, avatarUrl: who.user.avatarUrl });

test('create: the creator is owner and first member, with the stored zone or UTC', async () => {
  await api.get('/api/groups').expect(401);
  const me = await register();
  const res = await api.post('/api/groups').set(me.auth)
    .send({ name: '  Night owls  ', icon: 'rocket', color: 'teal', timeZone: 'Asia/Tokyo' }).expect(201);
  expect(res.body).toEqual({ ok: true, group: {
    id: str, name: 'Night owls', icon: 'rocket', color: 'teal', timeZone: 'UTC', ownerUserId: me.user.id,
    maxMembers: 12, members: [{ ...person(me), joinedAt: iso, role: 'owner' }], inviteLink: null, invitations: [],
  } });
  // The owner's row says member: only owner_user_id says who runs the group.
  expect((await db.query('SELECT role FROM group_members WHERE group_id=$1', [res.body.group.id])).rows)
    .toEqual([{ role: 'member' }]);
  await db.query("UPDATE user_profiles SET timezone='Asia/Ho_Chi_Minh' WHERE user_id=$1", [me.user.id]);
  expect((await createGroup(me)).timeZone).toBe('Asia/Ho_Chi_Minh');
  expect((await createGroup(me, 'n'.repeat(60))).name).toHaveLength(60);
});

test('create and edit refuse bad values', async () => {
  const me = await register(), group = await createGroup(me);
  const good = { name: 'a', icon: 'book', color: 'blue' };
  for (const bad of [{ name: '' }, { name: '   ' }, { name: 'n'.repeat(61) }, { name: 'a\0b' }, { name: 1 },
    { icon: 'skull' }, { color: 'black' }]) {
    expect((await api.post('/api/groups').set(me.auth).send({ ...good, ...bad }).expect(400)).body.code)
      .toBe('INVALID_INPUT');
    expect((await api.patch(gurl(group.id)).set(me.auth).send(bad).expect(400)).body.code).toBe('INVALID_INPUT');
  }
  await api.post('/api/groups').set(me.auth).send({ name: 'a', icon: 'book' }).expect(400);
});

test('list: my groups by name and my invitations', async () => {
  const me = await register(), host = await register();
  await api.get('/api/groups').set(me.auth).expect(200, { ok: true, groups: [], invitations: [] });
  const b = await createGroup(me, 'b'), a = await createGroup(host, 'a');
  await api.post(gurl(a.id, '/join')).set(me.auth).send({ inviteCode: await linkFor(a.id, host) }).expect(200);
  const c = await createGroup(host, 'c');
  await invite(c.id, host, me.credentials.username).expect(201);
  const { body } = await api.get('/api/groups').set(me.auth).expect(200);
  const summary = (id: string, name: string, memberCount: number) => ({ id, name, icon: 'book', color: 'blue', memberCount });
  expect(body).toEqual({ ok: true,
    groups: [{ ...summary(a.id, 'a', 2), role: 'member' }, { ...summary(b.id, 'b', 1), role: 'owner' }],
    invitations: [{ group: summary(c.id, 'c', 1), invitedBy: person(host), createdAt: iso }] });
});

test('read: link and invitations only for owner and moderators, members longest first', async () => {
  const owner = await register(), invited = await register(), group = await createGroup(owner);
  const mod = await addMember(group.id, owner, 'moderator'), member = await addMember(group.id, owner);
  const code = await linkFor(group.id, mod);
  await invite(group.id, mod, invited.credentials.username).expect(201);
  for (const who of [owner, mod, member]) {
    const { body } = await api.get(gurl(group.id)).set(who.auth).expect(200);
    expect(body.group.members.map((m: { userId: string; role: string }) => [m.userId, m.role]))
      .toEqual([[owner.user.id, 'owner'], [mod.user.id, 'moderator'], [member.user.id, 'member']]);
    if (who === member) expect(body.group).toMatchObject({ inviteLink: null, invitations: [] });
    else expect(body.group).toMatchObject({ inviteLink: { code, expiresAt: iso },
      invitations: [{ person: person(invited), createdAt: iso }] });
  }
});

test('edit: the owner changes name, icon and color', async () => {
  const owner = await register(), group = await createGroup(owner);
  const changed = (await api.patch(gurl(group.id)).set(owner.auth)
    .send({ name: ' New ', icon: 'star' }).expect(200)).body.group;
  expect(changed).toMatchObject({ name: 'New', icon: 'star', color: 'blue' });
  expect((await api.patch(gurl(group.id)).set(owner.auth).send({ color: 'red' }).expect(200)).body.group)
    .toMatchObject({ name: 'New', icon: 'star', color: 'red' });
});

type Command = [name: string, method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object];
async function commands() {
  const owner = await register(), group = await createGroup(owner);
  const mod = await addMember(group.id, owner, 'moderator'), other = await addMember(group.id, owner, 'moderator');
  const member = await addMember(group.id, owner), second = await addMember(group.id, owner);
  const stranger = await register(), invited = await register();
  await invite(group.id, owner, invited.credentials.username).expect(201);
  await linkFor(group.id, owner);
  return { group, owner, mod, other, member, second, stranger, invited };
}
function all(x: Awaited<ReturnType<typeof commands>>): Command[] {
  return [
    ['read', 'get', ''],
    ['edit', 'patch', '', { name: 'x' }],
    ['make link', 'post', '/invite-link'],
    ['withdraw link', 'delete', '/invite-link'],
    ['invite', 'post', '/invitations', { username: x.stranger.credentials.username }],
    ['take back', 'delete', '/invitations/' + x.invited.user.id],
    ['remove member', 'delete', '/members/' + x.member.user.id],
    ['remove moderator', 'delete', '/members/' + x.other.user.id],
    ['remove owner', 'delete', '/members/' + x.owner.user.id],
    ['make moderator', 'patch', '/members/' + x.member.user.id, { role: 'moderator' }],
    ['make member', 'patch', '/members/' + x.other.user.id, { role: 'member' }],
    ['hand over', 'put', '/owner', { userId: x.member.user.id }],
  ];
}
const run = (id: string, who: Account, [, method, path, body]: Command) =>
  api[method](gurl(id, path)).set(who.auth).send(body);

test('a stranger and an unknown id get the same 404 everywhere and change nothing', async () => {
  const x = await commands();
  const before = await state(x.group.id), unknown = crypto.randomUUID();
  const list: Command[] = [...all(x), ['leave', 'post', '/leave'], ['preview', 'get', '/preview'], ['join', 'post', '/join']];
  for (const command of list) {
    const real = await run(x.group.id, x.stranger, command), none = await run(unknown, x.stranger, command);
    expect([real.status, real.body], command[0]).toEqual([404, notFound]);
    expect([none.status, none.body], command[0]).toEqual([404, notFound]);
  }
  expect(await state(x.group.id)).toEqual(before);
});

test('a member may only read and leave', async () => {
  const x = await commands();
  const before = await state(x.group.id);
  const owners = ['edit', 'make moderator', 'make member', 'hand over'];
  for (const command of all(x).slice(1)) {
    const res = await run(x.group.id, x.second, command);
    expect([res.status, res.body], command[0]).toEqual([403, owners.includes(command[0]) ? notOwner : notModerator]);
  }
  // Removing oneself or an unknown user is refused for the same reason.
  for (const id of [x.second.user.id, crypto.randomUUID()])
    await api.delete(gurl(x.group.id, '/members/' + id)).set(x.second.auth).expect(403, notModerator);
  expect(await state(x.group.id)).toEqual(before);
  await run(x.group.id, x.second, all(x)[0]).expect(200);
});

test('a moderator helps with people and nothing else', async () => {
  const x = await commands();
  const expected: Record<string, object> = { edit: notOwner, 'remove moderator': target, 'remove owner': target,
    'make moderator': notOwner, 'make member': notOwner, 'hand over': notOwner };
  for (const command of all(x)) {
    const before = await state(x.group.id);
    const res = await run(x.group.id, x.mod, command);
    if (expected[command[0]]) {
      expect([res.status, res.body], command[0]).toEqual([403, expected[command[0]]]);
      expect(await state(x.group.id)).toEqual(before);
    } else expect(res.status, command[0]).toBeLessThan(300);
  }
  await api.delete(gurl(x.group.id, '/members/' + x.mod.user.id)).set(x.mod.auth).expect(403, target);
  await api.delete(gurl(x.group.id, '/members/' + crypto.randomUUID())).set(x.mod.auth).expect(404, noMember);
});

test('the owner runs every command, but not against themselves', async () => {
  const x = await commands();
  const { group: { id }, owner } = x;
  await api.delete(gurl(id, '/members/' + owner.user.id)).set(owner.auth).expect(403, target);
  await api.patch(gurl(id, '/members/' + owner.user.id)).set(owner.auth).send({ role: 'moderator' }).expect(403, target);
  for (const [method, body] of [['delete'], ['patch', { role: 'moderator' }]] as const)
    await api[method](gurl(id, '/members/' + x.stranger.user.id)).set(owner.auth).send(body).expect(404, noMember);
  await api.put(gurl(id, '/owner')).set(owner.auth).send({ userId: x.stranger.user.id }).expect(404, noMember);
  await api.patch(gurl(id, '/members/' + x.member.user.id)).set(owner.auth).send({ role: 'owner' }).expect(400);
  // 'remove member' last: the commands before it still need that member.
  const rest = all(x).filter(([name]) => !['remove owner', 'hand over', 'make member'].includes(name));
  for (const command of rest.sort((a, b) => Number(a[0] === 'remove member') - Number(b[0] === 'remove member')))
    expect((await run(id, owner, command)).status, command[0]).toBeLessThan(300);
});

test('make and unmake a moderator; the same role again changes nothing', async () => {
  const owner = await register(), group = await createGroup(owner);
  const helper = await addMember(group.id, owner);
  const path = gurl(group.id, '/members/' + helper.user.id);
  for (let i = 0; i < 2; i++) {
    const { body } = await api.patch(path).set(owner.auth).send({ role: 'moderator' }).expect(200);
    expect(body.group.members[1]).toMatchObject({ userId: helper.user.id, role: 'moderator' });
  }
  await api.post(gurl(group.id, '/invite-link')).set(helper.auth).expect(201);
  await api.patch(path).set(owner.auth).send({ role: 'member' }).expect(200);
  await api.post(gurl(group.id, '/invite-link')).set(helper.auth).expect(403, notModerator);
});

test('leave: the owner hands over first, the last member deletes the group', async () => {
  const owner = await register(), invited = await register(), group = await createGroup(owner);
  const member = await addMember(group.id, owner);
  await api.post(gurl(group.id, '/leave')).set(owner.auth)
    .expect(409, error('Hand over the group before you leave.', 'OWNER_MUST_HAND_OVER'));
  await api.post(gurl(group.id, '/leave')).set(member.auth).expect(200, { ok: true });
  await api.get(gurl(group.id)).set(member.auth).expect(404, notFound);
  await invite(group.id, owner, invited.credentials.username).expect(201);
  await api.post(gurl(group.id, '/leave')).set(owner.auth).expect(200, { ok: true });
  expect(await state(group.id)).toEqual({ group: [], members: [], invitations: [] });
});

test('hand over: the old owner stays a member, a moderator becomes the plain owner', async () => {
  const owner = await register(), group = await createGroup(owner);
  const next = await addMember(group.id, owner, 'moderator');
  // To oneself: nothing changes.
  await api.put(gurl(group.id, '/owner')).set(owner.auth).send({ userId: owner.user.id }).expect(200);
  expect((await roster(group.id))[owner.user.id]).toBe('owner');
  const { body } = await api.put(gurl(group.id, '/owner')).set(owner.auth).send({ userId: next.user.id }).expect(200);
  expect(body.group).toMatchObject({ ownerUserId: next.user.id, inviteLink: null, invitations: [] });
  expect(await roster(group.id)).toEqual({ [owner.user.id]: 'member', [next.user.id]: 'owner' });
  expect((await db.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [group.id, next.user.id])).rows)
    .toEqual([{ role: 'member' }]);
  await api.patch(gurl(group.id)).set(owner.auth).send({ name: 'x' }).expect(403, notOwner);
  await api.post(gurl(group.id, '/leave')).set(owner.auth).expect(200);
});

test('remove: the link is withdrawn, so the removed person cannot walk back in', async () => {
  const owner = await register(), group = await createGroup(owner);
  const member = await addMember(group.id, owner);
  const code = await linkFor(group.id, owner);
  await api.delete(gurl(group.id, '/members/' + member.user.id)).set(owner.auth).expect(200, { ok: true });
  await api.get(gurl(group.id)).set(member.auth).expect(404, notFound);
  await api.post(gurl(group.id, '/join')).set(member.auth).send({ inviteCode: code })
    .expect(403, error('This invite is no longer valid.', 'INVITE_INVALID'));
  expect((await api.get(gurl(group.id)).set(owner.auth).expect(200)).body.group.inviteLink).toBeNull();
});
