import { expect, test } from 'vitest';
import { api, db, register } from '../../helpers/fixtures.ts';
import type { Account } from '../../helpers/groups.ts';

const social = '/api/social/';
const person = async (a: Account, b: Account) =>
  (await api.get(social + 'people/' + b.user.id).set(a.auth).expect(200));
const desk = async (a: Account, b: Account) => (await person(a, b)).body.profile.desk;
const sharing = (a: Account, goals: boolean) => api.put(social + 'sharing').set(a.auth).send({ goals }).expect(200);
const put = (a: Account, body: object) => api.put('/api/users/desk').set(a.auth).send(body).expect(200);
const slots = ['plant', null, null, null, null, null];
const shown = [{ key: 'plant', name: expect.any(String), emoji: '🪴' }, null, null, null, null, null];

async function owner() {
  const who = await register();
  await db.query("INSERT INTO surprise_draws(user_id,day,item_key) VALUES($1,'2025-03-10','plant'),($1,'2025-03-11','mug')",
    [who.user.id]);
  await put(who, { slots, isVisible: true });
  return who;
}

test('myself: only the switch and the places decide', async () => {
  const me = await owner();
  expect(await desk(me, me)).toEqual(shown);
  await put(me, { isVisible: false });
  expect(await desk(me, me)).toBeNull();
  await put(me, { isVisible: true, slots: Array(6).fill(null) });
  expect(await desk(me, me)).toBeNull();
});

test('others see the places while I share something, and nothing else', async () => {
  const me = await owner(), follower = await register(), stranger = await register();
  expect(await desk(stranger, me)).toBeNull();
  await sharing(me, true);
  await api.put(social + 'following/' + me.user.id).set(follower.auth).expect(200);
  expect(await desk(follower, me)).toEqual(shown);
  const res = await person(stranger, me);
  expect(res.body.profile.desk).toEqual(shown);
  for (const hidden of ['mug', 'surprise', '2025-03', 'foundAt', 'badge']) expect(res.text).not.toContain(hidden);
  await put(me, { isVisible: false });
  expect(await desk(follower, me)).toBeNull();
  await put(me, { isVisible: true, slots: Array(6).fill(null) });
  expect(await desk(follower, me)).toBeNull();
  await put(me, { slots });
  await sharing(me, false);
  expect(await desk(follower, me)).toBeNull();
});

test('removed, sharing nothing and no desk at all give the same bytes', async () => {
  const me = await owner(), other = await register();
  await sharing(me, true);
  await api.delete(social + 'followers/' + other.user.id).set(me.auth).expect(200);
  const removed = (await person(other, me)).text;
  await api.delete(social + 'removed/' + other.user.id).set(me.auth).expect(200);
  await sharing(me, false);
  const nothing = (await person(other, me)).text;
  expect(removed).toBe(nothing);
  await db.query('DELETE FROM desks WHERE user_id=$1', [me.user.id]);
  expect((await person(other, me)).text).toBe(nothing);
  expect(JSON.parse(nothing).profile.desk).toBeNull();
});
