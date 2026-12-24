import { expect, test } from 'vitest';
import type { Socket } from 'socket.io-client';
import { api, db, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { drain } from '../../helpers/events.ts';
import { createGroup, gurl, invite, linkFor, type Account } from '../../helpers/groups.ts';

/** The events of one socket. An ack comes after everything emitted to that socket before it. */
async function listen(who: Account) {
  const socket: Socket = await connect(who.token);
  const seen: unknown[] = [];
  socket.on('group:changed', payload => seen.push(payload));
  return async () => {
    await socket.emitWithAck('room:leave', {});
    return seen.splice(0);
  };
}
async function scene() {
  const owner = await register(), mod = await register(), member = await register(), person = await register(),
    stranger = await register();
  const group = await createGroup(owner);
  const code = await linkFor(group.id, owner);
  for (const who of [mod, member]) await api.post(gurl(group.id, '/join')).set(who.auth).send({ inviteCode: code }).expect(200);
  await api.patch(gurl(group.id, '/members/' + mod.user.id)).set(owner.auth).send({ role: 'moderator' }).expect(200);
  const who = { owner, owner2: owner, mod, member, person, stranger };
  const names = Object.keys(who) as (keyof typeof who)[];
  const sockets = await Promise.all(names.map(async name => [name, await listen(who[name])] as const));
  const id = group.id as string;
  async function expectFor(label: string, expected: (keyof typeof who)[]) {
    for (const [name, read] of sockets)
      expect(await read(), label + ' ' + name).toEqual(expected.includes(name) ? [{ groupId: id }] : []);
  }
  return { ...who, id, code, expectFor };
}
const members = ['owner', 'owner2', 'mod', 'member'] as const;
const withPerson = [...members, 'person'] as const;

test('who receives group:changed, for each command', async () => {
  const x = await scene();
  const { id, owner, mod, member, person } = x;
  const check = async (label: string, request: PromiseLike<{ status: number }>, expected: Parameters<typeof x.expectFor>[1]) => {
    expect((await request).status, label).toBeLessThan(300);
    await x.expectFor(label, expected);
  };
  const role = (value: string) => api.patch(gurl(id, '/members/' + member.user.id)).set(owner.auth).send({ role: value });
  const takeBack = (by: Account) => api.delete(gurl(id, '/invitations/' + person.user.id)).set(by.auth);
  const name = person.credentials.username;
  await check('edit', api.patch(gurl(id)).set(owner.auth).send({ name: 'x' }), [...members]);
  await check('role', role('moderator'), [...members]);
  await check('same role', role('moderator'), []);
  await check('role back', role('member'), [...members]);
  await check('link', api.post(gurl(id, '/invite-link')).set(mod.auth), [...members]);
  await check('withdraw link', api.delete(gurl(id, '/invite-link')).set(mod.auth), [...members]);
  await check('no link to withdraw', api.delete(gurl(id, '/invite-link')).set(mod.auth), []);
  await check('invite', invite(id, mod, name), [...withPerson]);
  await check('invite again', invite(id, mod, name), []);
  await check('take back', takeBack(owner), [...withPerson]);
  await check('take back again', takeBack(owner), []);
  await check('invite', invite(id, mod, name), [...withPerson]);
  await check('decline', takeBack(person), [...withPerson]);
  await check('invite', invite(id, mod, name), [...withPerson]);
  await check('join', api.post(gurl(id, '/join')).set(person.auth), [...withPerson]);
  await check('join again', api.post(gurl(id, '/join')).set(person.auth), []);
  await check('remove', api.delete(gurl(id, '/members/' + person.user.id)).set(mod.auth), [...withPerson]);
  await check('hand over', api.put(gurl(id, '/owner')).set(owner.auth).send({ userId: member.user.id }), [...members]);
  await check('leave', api.post(gurl(id, '/leave')).set(mod.auth), [...members]);
  // Refused commands say nothing.
  expect((await api.patch(gurl(id)).set(owner.auth).send({ name: 'y' })).status).toBe(403);
  await x.expectFor('refused', []);
});

test('deleting the group tells the leaver and the invited', async () => {
  const owner = await register(), person = await register();
  const { id } = await createGroup(owner);
  await invite(id, owner, person.credentials.username).expect(201);
  const readers = [await listen(owner), await listen(person)];
  await api.post(gurl(id, '/leave')).set(owner.auth).expect(200);
  for (const read of readers) expect(await read()).toEqual([{ groupId: id }]);
});

test('the achievement event still reaches both tabs once, and nobody else', async () => {
  await db.query('UPDATE domain_events SET processed_at=clock_timestamp() WHERE processed_at IS NULL');
  const me = await register(), other = await register();
  const tabs = await Promise.all([me, me, other].map(who => connect(who.token)));
  const seen = tabs.map(socket => {
    const list: unknown[] = [];
    socket.on('achievement:unlocked', value => list.push(value));
    return list;
  });
  const achievement = { code: 'x', name: 'X', description: 'x', rarity: 'common' };
  await db.query("INSERT INTO domain_events(type,user_id,payload) VALUES('achievement.unlocked',$1,$2)",
    [me.user.id, achievement]);
  await drain();
  for (const socket of tabs) await socket.emitWithAck('room:leave', {});
  expect(seen).toEqual([[achievement], [achievement], []]);
});
