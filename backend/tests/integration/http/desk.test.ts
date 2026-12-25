import { setRandomInt } from '../../helpers/boot.ts';
import { expect, test } from 'vitest';
import { api, db, register, iso } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { session, timer, type Account } from '../../helpers/timers.ts';

const path = '/api/users/desk';
const empty = Array(6).fill(null);
const row = (...keys: (string | null)[]) => [...keys, ...empty].slice(0, 6);
const get = async (who: Account) => (await api.get(path).set(who.auth).expect(200)).body;
const put = (who: Account, body: object) => api.put(path).set(who.auth).send(body);
const stored = async (who: Account) => (await db.query('SELECT * FROM desks WHERE user_id=$1', [who.user.id])).rows;
const plant = { key: 'plant', name: expect.any(String), emoji: '🪴' };
const bookshelf = { key: 'bookshelf', name: expect.any(String), emoji: '📚' };
async function badges(who: Account, count: number) {
  for (let i = 0; i < count; i++) {
    const code = crypto.randomUUID();
    await db.query(`WITH a AS (INSERT INTO achievements(code,name) VALUES($2,'Test') RETURNING id)
      INSERT INTO user_achievements(user_id,achievement_id) SELECT $1,id FROM a`, [who.user.id, code]);
  }
}
const item = (key: string, badgesNeeded: number, isMine: boolean) =>
  ({ key, name: expect.any(String), emoji: expect.any(String), badgesNeeded, isMine });
const initial = { ok: true, desk: { slots: empty, isVisible: false,
  badgeItems: [item('bookshelf', 1, false), item('energy_orb', 3, false), item('trophy', 5, false),
    item('star_fragment', 10, false)],
  surprises: { on: true, oneIn: 3, found: [], left: 8 } } };

test('requires authentication', async () => {
  await api.get(path).expect(401);
  await api.put(path).send({ isVisible: true }).expect(401);
});

test('GET without a row gives the defaults and writes nothing', async () => {
  const me = await register();
  expect(await get(me)).toEqual(initial);
  expect(await stored(me)).toEqual([]);
});

test('place, move and clear; a partial change keeps the rest', async () => {
  const me = await register();
  await badges(me, 1);
  await db.query("INSERT INTO surprise_draws(user_id,day,item_key) VALUES($1,'2025-03-10','plant')", [me.user.id]);
  const placed = await put(me, { slots: row('bookshelf', null, 'plant') }).expect(200);
  expect(placed.body.desk.slots).toEqual(row(null, null, null).map((_, i) => [bookshelf, null, plant][i] ?? null));
  expect(placed.body).toEqual(await get(me));
  await put(me, { isVisible: true }).expect(200);
  await put(me, { surprisesOn: false }).expect(200);
  let desk = (await get(me)).desk;
  expect([desk.slots, desk.isVisible, desk.surprises.on]).toEqual([placed.body.desk.slots, true, false]);
  desk = (await put(me, { slots: row('plant', 'bookshelf') }).expect(200)).body.desk;
  expect(desk.slots).toEqual([plant, bookshelf, null, null, null, null]);
  desk = (await put(me, { slots: empty }).expect(200)).body.desk;
  expect([desk.slots, desk.isVisible]).toEqual([empty, true]);
});

test('every refusal leaves the desk as it was', async () => {
  const me = await register();
  await badges(me, 1);
  await put(me, { slots: row('bookshelf'), isVisible: true }).expect(200);
  const before = await stored(me);
  for (const body of [
    { slots: row('nope') }, { slots: row('trophy') }, { slots: row('plant') },
    { slots: row('bookshelf', 'bookshelf') }, { slots: empty.slice(1) }, { slots: [...empty, null] },
    { slots: row('trophy'), isVisible: false, surprisesOn: false }, {}, { isVisible: 'yes' }, { extra: true },
  ]) expect((await put(me, body).expect(400)).body, JSON.stringify(body)).toMatchObject({ code: 'INVALID_INPUT' });
  expect(await stored(me)).toEqual(before);
});

test('a key the catalogue does not know is an empty place', async () => {
  const me = await register();
  await db.query("INSERT INTO desks(user_id,slots) VALUES($1,'{gone,NULL,NULL,NULL,NULL,NULL}')", [me.user.id]);
  expect((await get(me)).desk.slots).toEqual(empty);
});

test('a miss shows nowhere but in the export, a find with its time', async () => {
  const me = await register();
  await timer([{ who: me }]);
  const after = await get(me);
  // The timer may earn badges; nothing else changes.
  expect(after.desk.surprises).toEqual(initial.desk.surprises);
  expect(JSON.stringify(after)).not.toContain('2025-03-10');
  setRandomInt(() => 0);
  await timer([{ who: me }], '2025-03-11T10:00:00.000Z');
  await timer([{ who: me }], '2025-03-12T10:00:00.000Z');
  const desk = (await get(me)).desk;
  expect(desk.surprises).toEqual({ on: true, oneIn: 3, left: 6, found: [
    { key: 'mug', name: expect.any(String), emoji: '☕', foundAt: iso }, { ...plant, foundAt: iso }] });
  const { body } = await api.get('/api/users/me/export').set(me.auth).expect(200);
  expect(body.progress.desk).toEqual({ slots: empty, isVisible: false, surprisesOn: true, draws: [
    { day: '2025-03-10', itemKey: null, createdAt: iso }, { day: '2025-03-11', itemKey: 'plant', createdAt: iso },
    { day: '2025-03-12', itemKey: 'mug', createdAt: iso }] });
  await put(me, { isVisible: true }).expect(200);
  await api.delete('/api/users/me').set(me.auth).send({ password: me.credentials.password }).expect(200);
  for (const table of ['desks', 'surprise_draws'])
    expect((await db.query(`SELECT 1 FROM ${table} WHERE user_id=$1`, [me.user.id])).rows).toEqual([]);
});

test('open lists the rules not earned, in the order of the table, and earned ones leave it', async () => {
  const me = await register();
  const read = async () => (await api.get('/api/users/achievements').set(me.auth).expect(200)).body;
  const codes = ['first_room', 'five_rooms', 'ten_rooms', 'twenty_five_rooms', 'streak_3', 'streak_7',
    'messages_50', 'focus_10_hours', 'focus_50_hours', 'goal_sessions_10'];
  const before = await read();
  expect(before.open.map((r: { code: string }) => r.code)).toEqual(codes);
  expect(before.open[0]).toEqual({ code: 'first_room', name: 'First Step',
    description: 'Joined your first study room', rarity: 'common' });
  const made = await session([{ who: me }]);
  await db.query('INSERT INTO room_members(room_id,user_id) VALUES($1,$2)', [made.roomId, me.user.id]);
  await drain();
  const after = await read();
  expect(after.achievements.map((a: { code: string }) => a.code)).toContain('first_room');
  expect(after.open.map((r: { code: string }) => r.code)).toEqual(codes.filter(c => c !== 'first_room'));
});
