import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { expect, test } from 'vitest';
import { createRoomRepository } from '../../src/modules/rooms/repositories/repository.ts';
import { createPlacement } from '../../src/modules/rooms/services/placement.ts';
import { runJob } from '../helpers/boot.ts';
import { api, createAndVacate, db, register } from '../helpers/fixtures.ts';

const anchors = Array.from({ length: 10 }, (_, index) => 'L' + (index + 1));
const age = (roomId: string, days: number) =>
  db.query('UPDATE study_rooms SET created_at=now()-make_interval(days=>$2) WHERE id=$1', [roomId, days]);

test('0035 preserves the eight assigned rooms, placement fills the new tables, and Down restores the eight', async () => {
  const name = 'education_online_test_095_' + crypto.randomUUID().replaceAll('-', '') + '_test';
  const url = new URL(process.env.TEST_DATABASE_URL!);
  url.pathname = '/' + name;
  await db.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'`);
  const isolated = new pg.Pool({ connectionString: url.toString() });
  try {
    execFileSync('npm', ['run', 'db:migrate', '--', '34'], {
      cwd: new URL('../../', import.meta.url), env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'pipe',
    });
    const { rows: rooms } = await isolated.query<{ id: string }>(`
      INSERT INTO study_rooms (title,slug,created_at)
      SELECT 'room-' || n, 'room-' || n, now()-make_interval(hours=>n)
      FROM generate_series(1,11) n ORDER BY n RETURNING id`);
    const assigned = (prefix: string, version: number, count: number) =>
      rooms.slice(0, count).map(({ id }, index) => ({
        room_id: id, hall: 'library', map_version: version, anchor: prefix + (index + 1),
      }));
    const rows = async () => {
      const result = await isolated.query(
        'SELECT room_id,hall,map_version,anchor FROM hall_table_placements');
      return rooms.flatMap(({ id }) => result.rows.filter(row => row.room_id === id));
    };
    await isolated.query(`
      INSERT INTO hall_table_placements (room_id,hall,map_version,anchor)
      SELECT id,'library',1,'T' || n FROM unnest($1::uuid[]) WITH ORDINALITY AS r(id,n)`,
    [rooms.slice(0, 8).map(room => room.id)]);
    expect(await rows()).toEqual(assigned('T', 1, 8));

    const unaffected = [
      { room_id: rooms[8].id, hall: 'attic', map_version: 1, anchor: 'T1' },
      { room_id: rooms[9].id, hall: 'library', map_version: 3, anchor: 'T2' },
    ];
    const addUnaffected = () => isolated.query(`
      INSERT INTO hall_table_placements (room_id,hall,map_version,anchor)
      VALUES ($1,'attic',1,'T1'),($2,'library',3,'T2')`, unaffected.map(row => row.room_id));
    await addUnaffected();
    const [up, down] = (await readFile(new URL('../../migrations/0035_wide_library.sql', import.meta.url), 'utf8'))
      .split('-- Down Migration');
    await isolated.query(up);
    expect(await rows()).toEqual([...assigned('L', 2, 8), ...unaffected]);

    await isolated.query('DELETE FROM hall_table_placements WHERE room_id=ANY($1)', [unaffected.map(row => row.room_id)]);
    const place = createPlacement({
      repo: createRoomRepository(isolated),
      sessions: { studyTimes: async () => new Map() },
      now: Date.now,
      changed: () => {},
    });
    await place();
    expect(await rows()).toEqual(assigned('L', 2, 10));

    await isolated.query(`
      INSERT INTO hall_table_placements (room_id,hall,map_version,anchor)
      VALUES ($1,'attic',1,'T1')`, [rooms[10].id]);
    await isolated.query(down);
    expect(await rows()).toEqual([...assigned('T', 1, 8), { ...unaffected[0], room_id: rooms[10].id }]);
  } finally {
    await isolated.end();
    await db.query('DROP DATABASE ' + name);
  }
}, 30_000);

test('eleven rooms get ten tables; an active wait displaces an idle room without a hold', async () => {
  await db.query("UPDATE study_rooms SET status='archived'");
  await runJob('attendance');
  const host = await register();
  const viewer = await register();
  const ids: string[] = [];
  for (let index = 0; index < 11; index++) ids.push((await createAndVacate(host)).id);
  const seating = async () => (await api.get('/api/rooms/hall-seating').set(viewer.auth)
    .query({ roomId: ids }).expect(200)).body;
  const byRoom = async () => {
    const { mapVersion, tables } = await seating();
    expect(mapVersion).toBe(2);
    const tableByRoom = new Map<string, string | null>(
      tables.map((table: { roomId: string; anchorId: string | null }) => [table.roomId, table.anchorId]),
    );
    return ids.map(id => tableByRoom.get(id));
  };
  expect(await byRoom()).toEqual([...anchors, null]);

  await age(ids[0], 10);
  await age(ids[1], 9);
  await age(ids[10], 8);
  await runJob('attendance');
  expect(await byRoom()).toEqual([...anchors, null]);

  await api.post('/api/rooms/' + ids[0] + '/join').set(viewer.auth).send({}).expect(200);
  await age(ids[10], 6);
  await runJob('attendance');
  expect(await byRoom()).toEqual(['L1', null, ...anchors.slice(2), 'L2']);
});

test('public room pages and filters exclude only bans for the requesting viewer', async () => {
  const host = await register();
  const viewer = await register();
  const other = await register();
  const ids: string[] = [];
  for (let index = 0; index < 26; index++) {
    const room = await createAndVacate(host, index % 2 ? 'Preferred Study 095' : 'General Study 095', {
      title: 'Paging room 095', difficultyLevel: 'advanced',
    });
    ids.push(room.id);
    await age(room.id, index);
  }
  await db.query(`
    INSERT INTO room_members (room_id,user_id,member_status)
    VALUES ($1,$4,'banned'),($2,$4,'banned'),($3,$4,'left')`,
  [ids[1], ids[13], ids[2], viewer.user.id]);
  const { rows: [topic] } = await db.query<{ id: string }>(
    "SELECT id FROM topics WHERE slug='preferred-study-095'");
  await api.put('/api/users/onboarding').set(viewer.auth).send({ topicIds: [topic.id], level: 'advanced' }).expect(200);

  const filters = { q: 'Paging room 095', level: 'advanced', state: 'open' };
  const page = async (account: typeof viewer, number: number, query = {}) => {
    const { body } = await api.get('/api/rooms').set(account.auth)
      .query({ ...filters, ...query, page: number }).expect(200);
    return { ids: body.publicRooms.map((room: { id: string }) => room.id), hasMore: body.hasMore };
  };
  const visible = ids.filter((_, index) => index !== 1 && index !== 13);
  expect(await page(viewer, 1)).toEqual({ ids: visible.slice(0, 12), hasMore: true });
  expect(await page(viewer, 2)).toEqual({ ids: visible.slice(12), hasMore: false });
  expect(await page(viewer, 3)).toEqual({ ids: [], hasMore: false });
  expect(await page(other, 1)).toEqual({ ids: ids.slice(0, 12), hasMore: true });
  expect(await page(other, 2)).toEqual({ ids: ids.slice(12, 24), hasMore: true });
  expect(await page(other, 3)).toEqual({ ids: ids.slice(24), hasMore: false });

  const preferred = visible.filter(id => ids.indexOf(id) % 2 === 1);
  expect(await page(viewer, 1, { topic: 'preferred-study-095' })).toEqual({ ids: preferred, hasMore: false });
  const forYou = [...preferred, ...visible.filter(id => !preferred.includes(id))];
  expect(await page(viewer, 1, { sort: 'for_you' })).toEqual({ ids: forYou.slice(0, 12), hasMore: true });
  expect(await page(viewer, 2, { sort: 'for_you' })).toEqual({ ids: forYou.slice(12), hasMore: false });
});
