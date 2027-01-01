import { expect, test } from 'vitest';
import { api, createAndVacate, db, register } from '../../helpers/fixtures.ts';

const path = '/api/users/onboarding';
async function topic(active = true) {
  const name = crypto.randomUUID();
  return (await db.query<{ id: string; slug: string; name: string }>(
    'INSERT INTO topics(name,slug,is_active) VALUES($1,$1,$2) RETURNING id,name,slug', [name, active])).rows[0];
}

test('private answers, skip before and after, ordered save and edit', async () => {
  const { auth } = await register();
  const read = async () => (await api.get(path).set(auth).expect(200)).body.onboarding;
  const put = async (body: object) => (await api.put(path).set(auth).send(body).expect(200)).body.onboarding;
  const empty = { done: false, topics: [], level: null, goal: null, timeZone: null };
  await api.get(path).expect(401);
  expect(await read()).toEqual(empty);
  expect(await put({ skip: true })).toEqual({ ...empty, done: true });
  const topics = [await topic(), await topic()].reverse();
  const topicIds = topics.map(t => t.id);
  const fields = { level: 'advanced', goal: 'x'.repeat(300), timeZone: 'Europe/Helsinki' };
  const saved = { done: true, topics, ...fields };
  expect(await put({ topicIds, ...fields })).toEqual(saved);
  expect(await put({ skip: true, timeZone: 'UTC' })).toEqual({ ...saved, timeZone: 'UTC' });
  expect(await read()).toEqual({ ...saved, timeZone: 'UTC' });
  expect((await api.get(path).set((await register()).auth).expect(200)).body.onboarding).toEqual(empty);
  for (const goal of ['', undefined]) {
    await put({ topicIds, ...fields });
    expect(await put({ topicIds: [topicIds[1]], level: 'beginner', goal }))
      .toEqual({ ...saved, topics: [topics[1]], level: 'beginner', goal: null });
  }
});

test('invalid answers save nothing', async () => {
  const { auth } = await register();
  const ids = await Promise.all(Array.from({ length: 6 }, async () => (await topic()).id));
  const before = (await api.get(path).set(auth).expect(200)).body;
  for (const bad of [{ topicIds: [] }, { topicIds: ids }, { topicIds: [ids[0], ids[0].toUpperCase()] },
    { topicIds: [crypto.randomUUID()] }, { topicIds: [(await topic(false)).id] }, { level: 'expert' },
    { goal: 'x'.repeat(301) }, { timeZone: 'GMT' }, { timeZone: 'Bad/Zone' }, { skip: true, timeZone: '+01:00' }]) {
    const input = 'skip' in bad ? bad : { level: 'advanced', topicIds: ids.slice(0, 5), timeZone: 'UTC', ...bad };
    await api.put(path).set(auth).send(input).expect(400);
    expect((await api.get(path).set(auth).expect(200)).body).toEqual(before);
  }
  await api.put(path).set(auth).send({ level: 'intermediate', topicIds: ids.slice(0, 5) }).expect(200);
});

test('for_you groups before paging and preserves filters and popular order', async () => {
  const who = await register(), q = crypto.randomUUID(), preferred = await topic();
  const matches: string[] = [], rest: string[] = [];
  for (let i = 0; i < 15; i++) {
    const room = await createAndVacate(who, i % 2 ? undefined : preferred.name, { title: q });
    (i % 2 ? rest : matches).unshift(room.id);
  }
  const list = async (sort?: string, page = 1, level = 'intermediate') =>
    (await api.get('/api/rooms').set(who.auth).query({ sort, page, q, level, state: 'open' }).expect(200))
      .body.publicRooms.map((r: { id: string }) => r.id);
  const popular = await list();
  expect(await list('for_you')).toEqual(popular);
  await api.put(path).set(who.auth).send({ topicIds: [preferred.id], level: 'beginner' }).expect(200);
  expect(await list('popular')).toEqual(popular);
  expect(await list()).toEqual(popular);
  expect(await list('for_you', 1, 'advanced')).toEqual([]);
  expect([...(await list('for_you')), ...(await list('for_you', 2))]).toEqual([...matches, ...rest]);
});
