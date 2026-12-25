import { expect, test } from 'vitest';
import type { Socket } from 'socket.io-client';
import { api, register } from '../../helpers/fixtures.ts';
import { connect } from '../../helpers/socket.ts';
import { addMember, createGroup, gurl, type Account } from '../../helpers/groups.ts';

async function listen(who: Account) {
  const socket: Socket = await connect(who.token);
  const seen: unknown[] = [];
  socket.on('group:changed', payload => seen.push(payload));
  return async () => {
    await socket.emitWithAck('room:leave', {});
    return seen.splice(0);
  };
}
async function side() {
  const owner = await register(), id = (await createGroup(owner)).id as string;
  const member = await addMember(id, owner);
  return { owner, member, id };
}
async function scene() {
  const a = await side(), b = await side(), stranger = await register();
  const readers = [await listen(a.owner), await listen(a.member), await listen(b.owner), await listen(b.member),
    await listen(stranger)];
  async function expectFor(label: string, toA: boolean, toB: boolean) {
    const one = (to: boolean, id: string) => to ? [{ groupId: id }] : [];
    const expected = [one(toA, a.id), one(toA, a.id), one(toB, b.id), one(toB, b.id), []];
    for (const [i, read] of readers.entries()) expect(await read(), label + ' ' + i).toEqual(expected[i]);
  }
  const code = async () => (await api.post(gurl(a.id, '/challenge/link')).set(a.owner.auth).expect(201)).body.link.code;
  const accept = async (value: string) =>
    api.post(gurl(b.id, '/challenge/accept')).set(b.owner.auth).send({ code: value }).expect(201);
  return { a, b, expectFor, code, accept };
}

test('goal, code, accept and stop', async () => {
  const { a, b, expectFor, code, accept } = await scene();
  const goal = () => api.put(gurl(a.id, '/weekly-goal')).set(a.owner.auth).send({ minutes: 60 }).expect(200);
  await goal();
  await expectFor('goal', true, false);
  await goal();
  await expectFor('same goal', false, false);
  await code();
  await expectFor('code', true, false);
  await api.delete(gurl(a.id, '/challenge/link')).set(a.owner.auth).expect(200);
  await expectFor('withdraw', true, false);
  await api.delete(gurl(a.id, '/challenge/link')).set(a.owner.auth).expect(200);
  await expectFor('nothing to withdraw', false, false);
  const value = await code();
  await expectFor('code', true, false);
  await api.get(gurl(b.id, '/challenge/preview')).query({ code: value }).set(b.owner.auth).expect(200);
  await expectFor('preview', false, false);
  await accept(value);
  await expectFor('accept', true, true);
  await api.post(gurl(b.id, '/challenge/stop')).set(b.owner.auth).expect(200);
  await expectFor('stop', true, true);
  await api.post(gurl(b.id, '/challenge/stop')).set(b.owner.auth).expect(409);
  await expectFor('stop again', false, false);
});

test.each(['leave', 'account'])('a group deleted by %s tells the other group', async how => {
  const owner = await register(), id = (await createGroup(owner)).id as string;
  const b = await side();
  const code = (await api.post(gurl(id, '/challenge/link')).set(owner.auth).expect(201)).body.link.code;
  await api.post(gurl(b.id, '/challenge/accept')).set(b.owner.auth).send({ code }).expect(201);
  const readers = [await listen(b.owner), await listen(b.member)];
  if (how === 'leave') await api.post(gurl(id, '/leave')).set(owner.auth).expect(200);
  else await api.delete('/api/users/me').set(owner.auth).send({ password: 'password' }).expect(200);
  for (const read of readers) expect(await read()).toEqual([{ groupId: b.id }]);
  expect((await api.get(gurl(b.id, '/challenge')).set(b.owner.auth).expect(200)).body.challenge).toBeNull();
});
