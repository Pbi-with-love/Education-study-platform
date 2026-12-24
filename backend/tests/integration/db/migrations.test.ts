import { readFile, readdir } from 'node:fs/promises';
import pg from 'pg';
import { expect, test } from 'vitest';
import { databaseUrl } from '../../helpers/env.ts';
import { migrate } from '../../helpers/migrate.ts';

async function schema(db: pg.Client) {
  const queries = [
    `SELECT table_name, column_name, ordinal_position, data_type, udt_name, is_nullable,
            column_default, character_maximum_length, numeric_precision, numeric_scale
     FROM information_schema.columns WHERE table_schema='public' ORDER BY 1,3`,
    "SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2",
    `SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid)
     FROM pg_constraint WHERE connamespace='public'::regnamespace ORDER BY 1,2`,
    `SELECT tgname, pg_get_triggerdef(oid) FROM pg_trigger
     WHERE NOT tgisinternal ORDER BY 1,2`,
  ];
  const result = [];
  for (const sql of queries) result.push((await db.query(sql)).rows);
  return result;
}

async function populate(db: pg.Client) {
  await db.query(await readFile(new URL('../../fixtures/legacy-schema.sql', import.meta.url), 'utf8'));
  await db.query(`
    INSERT INTO users(email) VALUES ('guest@example.test');
    INSERT INTO study_rooms(title,slug) VALUES ('Graphs','graphs');
    INSERT INTO room_sessions(room_id,title,started_at,ended_at)
      SELECT id,'old','2025-01-01',NULL FROM study_rooms;
    INSERT INTO room_sessions(room_id,title,started_at) SELECT id,'new','2025-01-02' FROM study_rooms;
    INSERT INTO room_sessions(room_id,title,started_at,ended_at)
      SELECT id,'ended','2024-01-01','2024-01-02' FROM study_rooms;
    INSERT INTO session_participants(session_id,user_id,joined_at,left_at)
      SELECT s.id,u.id,v.j::timestamptz,v.l::timestamptz FROM users u CROSS JOIN room_sessions s
      JOIN (VALUES ('old','2025-01-01',NULL),('old','2025-01-02',NULL),
                   ('new','2025-01-03',NULL),('new','2025-01-04','2025-01-05'),
                   ('ended','2024-01-01',NULL)) v(title,j,l) ON v.title=s.title;
    INSERT INTO room_messages(session_id,body) SELECT id,'repair' FROM room_sessions WHERE title='new';
    INSERT INTO room_messages(body) VALUES ('orphan');
    INSERT INTO room_messages(room_id,body) SELECT id,'normal' FROM study_rooms;
  `);
}

async function checkRepair(db: pg.Client) {
  expect((await db.query('SELECT title,ended_at::date::text AS end_date FROM room_sessions ORDER BY title')).rows)
    .toEqual([
      { title: 'ended', end_date: '2024-01-02' },
      { title: 'new', end_date: '2025-01-05' },
      { title: 'old', end_date: null },
    ]);
  expect((await db.query({
    text: `SELECT joined_at::date::text,left_at::date::text,last_seen_at::date::text
           FROM session_participants ORDER BY joined_at`, rowMode: 'array',
  })).rows).toEqual([
    ['2024-01-01', '2024-01-01', '2024-01-01'],
    ['2025-01-01', null, '2025-01-01'],
    ['2025-01-02', '2025-01-02', '2025-01-02'],
    ['2025-01-03', '2025-01-03', '2025-01-03'],
    ['2025-01-04', '2025-01-05', '2025-01-05'],
  ]);
  const room = (await db.query('SELECT id FROM study_rooms')).rows[0].id;
  expect((await db.query('SELECT body,room_id FROM room_messages ORDER BY body')).rows)
    .toEqual([{ body: 'normal', room_id: room }, { body: 'repair', room_id: room }]);
}

async function checkGuards(db: pg.Client) {
  const open = () => db.query('INSERT INTO room_sessions(room_id) SELECT id FROM study_rooms');
  const join = () => db.query(`INSERT INTO session_participants(session_id,user_id)
    SELECT s.id,u.id FROM room_sessions s CROSS JOIN users u WHERE ended_at IS NULL
    RETURNING last_seen_at`);
  await expect(open()).rejects.toMatchObject({ code: '23505', constraint: 'uq_room_sessions_open' });
  await expect(join()).rejects.toMatchObject({ code: '23505', constraint: 'uq_session_participants_open' });
  await expect(db.query('INSERT INTO room_messages DEFAULT VALUES')).rejects
    .toMatchObject({ code: '23502', column: 'room_id' });
  await db.query('UPDATE session_participants SET left_at=now() WHERE left_at IS NULL');
  expect((await join()).rows[0].last_seen_at).toBeInstanceOf(Date);
  await db.query('UPDATE room_sessions SET ended_at=now() WHERE ended_at IS NULL');
  expect((await open()).rowCount).toBe(1);
}

test('fresh install and legacy adoption converge, repair data and enforce live state once', async () => {
  const admin = new pg.Client({ connectionString: databaseUrl });
  await admin.connect();
  const files = (await readdir(new URL('../../../migrations/', import.meta.url)))
    .filter(name => name.endsWith('.sql')).sort();
  const schemas = [];
  try {
    for (const suffix of ['fresh', 'adopted']) {
      const url = new URL(databaseUrl);
      url.pathname += '_' + suffix;
      const name = url.pathname.slice(1);
      if (!/^education_online_test_[a-z0-9_]+$/.test(name) || name.length > 63) throw Error(name);
      const drop = () => admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await drop();
      const db = new pg.Client({ connectionString: url.href });
      try {
        await admin.query(`CREATE DATABASE "${name}"`);
        await db.connect();
        if (suffix === 'adopted') await populate(db);
        migrate(url.href);
        schemas.push(await schema(db));
        const history = async () => (await db.query('SELECT * FROM pgmigrations ORDER BY id')).rows;
        const before = await history();
        expect(before.map(row => row.name + '.sql')).toEqual(files);
        if (suffix === 'adopted') {
          await checkRepair(db);
          await checkGuards(db);
        }
        migrate(url.href);
        expect(await history()).toEqual(before);
      } finally {
        await db.end();
        await drop();
      }
    }
    expect(schemas[1]).toEqual(schemas[0]);
  } finally {
    await admin.end();
  }
}, 30000);
