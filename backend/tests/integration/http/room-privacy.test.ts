import { expect, test } from 'vitest';
import { api, createAndVacate, vacate, db, register } from '../../helpers/fixtures.ts';

type Account = Awaited<ReturnType<typeof register>>;

const get = async (user: Account, path: string) =>
  (await api.get('/api/' + path).set(user.auth).expect(200)).body;
const ids = (rooms: { id: string }[]) => rooms.map((room) => room.id);
const hide = (roomId: string) => db.query("UPDATE study_rooms SET visibility='private' WHERE id=$1", [roomId]);
const unique = (name: string) => name + ' ' + crypto.randomUUID().slice(0, 8);

test('rooms are created public with ten places unless asked otherwise', async () => {
  const user = await register();
  expect(await createAndVacate(user)).toMatchObject({ visibility: 'public', maxCapacity: 10 });
  for (const maxCapacity of [2, 20]) {
    const room = await createAndVacate(user, undefined, { visibility: 'private', maxCapacity });
    expect(room).toMatchObject({ visibility: 'private', maxCapacity });
    expect((await get(user, 'rooms')).history).toContainEqual(
      expect.objectContaining({ id: room.id, visibility: 'private', maxCapacity }),
    );
  }
  const typed = await createAndVacate(user, undefined, { roomType: 'private' });
  expect(typed).toMatchObject({ visibility: 'public', roomType: 'private', maxCapacity: 10 });
});

test.each([
  { visibility: 'unlisted' },
  { visibility: 'secret' },
  { visibility: null },
  { maxCapacity: 1 },
  { maxCapacity: 21 },
  { maxCapacity: 2.5 },
  { maxCapacity: '5' },
  { maxCapacity: null },
])('creating a room with %o is INVALID_INPUT', async (body) => {
  const user = await register();
  const res = await api.post('/api/rooms').set(user.auth).send({ title: 'Graphs', ...body });
  expect([res.status, res.body.code]).toEqual([400, 'INVALID_INPUT']);
});

test('private rooms stay out of the public list; history and last session need an active membership', async () => {
  const [owner, guest] = [await register(), await register()];
  const open = await createAndVacate(owner);
  const secret = await createAndVacate(owner);
  for (const room of [open, secret])
  {
    await api.post(`/api/rooms/${room.id}/join`).set(guest.auth).expect(200);
    await vacate(guest);
  }
  await hide(secret.id);
  const lobby = await get(guest, 'rooms');
  expect(ids(lobby.publicRooms)).toContain(open.id);
  expect(ids(lobby.publicRooms)).not.toContain(secret.id);
  expect(ids(lobby.history)).toEqual([secret.id, open.id]);
  expect((await get(guest, 'users/last-session')).room.id).toBe(secret.id);
  for (const status of ['banned', 'left']) {
    await db.query('UPDATE room_members SET member_status=$3 WHERE room_id=$1 AND user_id=$2', [
      secret.id,
      guest.user.id,
      status,
    ]);
    expect(ids((await get(guest, 'rooms')).history)).toEqual([open.id]);
    expect((await get(guest, 'users/last-session')).room.id).toBe(open.id);
  }
});

test('trending counts public rooms only and hides topics used only by hidden rooms', async () => {
  const others = (await db.query('UPDATE topics SET is_active=false WHERE is_active RETURNING id')).rows;
  try {
    const [owner, guest, insider] = [await register(), await register(), await register()];
    const [shared, secretOnly, unused] = [unique('Shared'), unique('Secret'), unique('Unused')];
    const open = await createAndVacate(owner, shared);
    const secret = await createAndVacate(owner, shared);
    const lone = await createAndVacate(owner, secretOnly);
    await api.post(`/api/rooms/${open.id}/join`).set(guest.auth).expect(200);
    await api.post(`/api/rooms/${secret.id}/join`).set(insider.auth).expect(200);
    await hide(secret.id);
    await hide(lone.id);
    await db.query("INSERT INTO topics(slug,name,category) VALUES($1,$2,'programming')", [
      unused.toLowerCase().replace(' ', '-'),
      unused,
    ]);
    const { topics } = await get(owner, 'topics/trending');
    expect(
      topics.map((t: { name: string; roomCount: number; learnerCount: number }) => [
        t.name,
        t.roomCount,
        t.learnerCount,
      ]),
    ).toEqual([
      [shared, 1, 2],
      [unused, 0, 0],
    ]);
  } finally {
    await db.query('UPDATE topics SET is_active=true WHERE id=ANY($1)', [others.map((row) => row.id)]);
  }
});

test('creating a private room never renames an existing topic', async () => {
  const user = await register();
  const name = unique('Graph Theory');
  await createAndVacate(user, name);
  const secret = await createAndVacate(user, name.toUpperCase(), { visibility: 'private' });
  expect(secret.topic).toBe(name);
  expect((await db.query('SELECT name FROM topics WHERE lower(name)=lower($1)', [name])).rows).toEqual([
    { name },
  ]);
});
