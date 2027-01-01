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
    INSERT INTO room_messages(room_id,sender_user_id,message_type,body,deleted_at)
      SELECT r.id,CASE WHEN v.own THEN u.id END,v.type,v.body,v.gone::timestamptz
      FROM study_rooms r CROSS JOIN users u CROSS JOIN (VALUES
        (true,'ai','ai with sender',NULL),(false,'ai','ai without sender',NULL),
        (false,'ai','ai deleted','2025-01-01'),(true,'text','human',NULL),(false,'system','system',NULL)
      ) v(own,type,body,gone);
    INSERT INTO room_messages(room_id,sender_user_id,body,thread_root_message_id)
      SELECT root.room_id,u.id,v.body,root.id FROM users u
      CROSS JOIN (VALUES ('reply to ai','ai without sender'),('reply to human','human')) v(body,root)
      JOIN room_messages root ON root.body=v.root;
    INSERT INTO message_reactions(message_id,user_id,reaction_code)
      SELECT m.id,u.id,'🔥' FROM room_messages m CROSS JOIN users u WHERE m.body IN ('ai with sender','human');
    UPDATE room_sessions SET total_messages=7;
    INSERT INTO user_daily_metrics(user_id,metric_date,messages_sent) SELECT id,'2025-01-01',3 FROM users;
  `);
}

async function humanMessages(db: pg.Client) {
  return (await db.query(
    `SELECT m.id,m.body,m.message_type,m.created_at::text,m.sender_user_id,
       (SELECT json_agg(json_build_array(r.user_id,r.reaction_code,r.created_at) ORDER BY r.reaction_code)
        FROM message_reactions r WHERE r.message_id=m.id) AS reactions
     FROM room_messages m WHERE m.message_type<>'ai' AND m.body<>'orphan' ORDER BY m.body`,
  )).rows;
}

async function checkAiLeftovers(db: pg.Client, before: Awaited<ReturnType<typeof humanMessages>>) {
  // Only 'repair' gets its room from 0002; everything compared here stays as it was.
  expect(await humanMessages(db)).toEqual(before);
  expect((await db.query("SELECT body FROM room_messages WHERE body LIKE 'ai %'")).rows).toEqual([]);
  expect((await db.query('SELECT count(*)::int AS n FROM message_reactions')).rows).toEqual([{ n: 1 }]);
  expect((await db.query(
    `SELECT m.body,root.body AS root FROM room_messages m
     LEFT JOIN room_messages root ON root.id=m.thread_root_message_id
     WHERE m.body LIKE 'reply %' ORDER BY m.body`,
  )).rows).toEqual([{ body: 'reply to ai', root: null }, { body: 'reply to human', root: 'human' }]);
  expect((await db.query('SELECT DISTINCT total_messages FROM room_sessions')).rows)
    .toEqual([{ total_messages: 7 }]);
  expect((await db.query('SELECT messages_sent FROM user_daily_metrics')).rows).toEqual([{ messages_sent: 3 }]);
  expect((await db.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema='public'
     AND column_name IN ('has_ai_assistant','ai_summary_status','ai_personalization_enabled')`,
  )).rows).toEqual([]);
}

async function checkMessageGuards(db: pg.Client) {
  const insert = (type: string) => db.query(
    "INSERT INTO room_messages(room_id,message_type,body) SELECT id,$1,'check' FROM study_rooms", [type]);
  await expect(insert('ai')).rejects.toMatchObject({ code: '23514' });
  for (const type of ['text', 'system', 'file', 'summary']) expect((await insert(type)).rowCount).toBe(1);
  expect((await db.query(
    `SELECT conrelid::regclass::text AS source,confdeltype FROM pg_constraint
     WHERE contype='f' AND confrelid='room_messages'::regclass ORDER BY 1`,
  )).rows).toEqual([
    { source: 'message_mentions', confdeltype: 'c' },
    { source: 'message_reactions', confdeltype: 'c' },
    { source: 'notes', confdeltype: 'c' },
    { source: 'notifications', confdeltype: 'c' },
    { source: 'questions', confdeltype: 'n' },
    { source: 'room_messages', confdeltype: 'n' },
  ]);
}

async function checkClientMessageId(db: pg.Client) {
  expect((await db.query(
    `SELECT data_type,is_nullable FROM information_schema.columns
     WHERE table_name='room_messages' AND column_name='client_message_id'`,
  )).rows).toEqual([{ data_type: 'uuid', is_nullable: 'YES' }]);
  expect((await db.query('SELECT id FROM room_messages WHERE client_message_id IS NOT NULL')).rows).toEqual([]);
  const index = (await db.query(
    "SELECT indexdef FROM pg_indexes WHERE tablename='room_messages' AND indexdef LIKE '%client_message_id%'",
  )).rows.map((row) => row.indexdef);
  expect(index).toEqual([expect.stringMatching(
    /^CREATE UNIQUE INDEX .*\(sender_user_id, client_message_id\) WHERE \(client_message_id IS NOT NULL\)$/,
  )]);
}

async function checkRepair(db: pg.Client) {
  expect((await db.query('SELECT title,ended_at::date::text AS end_date FROM room_sessions ORDER BY title')).rows)
    .toEqual([
      { title: 'ended', end_date: '2024-01-02' },
      { title: 'new', end_date: '2025-01-05' },
      { title: 'old', end_date: '2025-01-02' },
    ]);
  expect((await db.query({
    text: `SELECT joined_at::date::text,left_at::date::text,last_seen_at::date::text
           FROM session_participants ORDER BY joined_at`, rowMode: 'array',
  })).rows).toEqual([
    ['2024-01-01', '2024-01-01', '2024-01-01'],
    ['2025-01-01', '2025-01-01', '2025-01-01'],
    ['2025-01-02', '2025-01-02', '2025-01-02'],
    ['2025-01-03', '2025-01-03', '2025-01-03'],
    ['2025-01-04', '2025-01-05', '2025-01-05'],
  ]);
  const room = (await db.query('SELECT id FROM study_rooms')).rows[0].id;
  expect((await db.query('SELECT body,room_id FROM room_messages ORDER BY body')).rows).toEqual(
    ['human', 'normal', 'repair', 'reply to ai', 'reply to human', 'system']
      .map((body) => ({ body, room_id: room })),
  );
}

async function checkGuards(db: pg.Client) {
  const open = () => db.query('INSERT INTO room_sessions(room_id) SELECT id FROM study_rooms');
  const join = () => db.query(`INSERT INTO session_participants(session_id,user_id,room_id,seat_number)
    SELECT s.id,u.id,s.room_id,1 FROM room_sessions s CROSS JOIN users u WHERE ended_at IS NULL
    RETURNING last_seen_at`);
  expect((await open()).rowCount).toBe(1);
  await expect(open()).rejects.toMatchObject({ code: '23505', constraint: 'uq_room_sessions_open' });
  expect((await join()).rowCount).toBe(1);
  await expect(join()).rejects.toMatchObject({ code: '23505' });
  const misplaced = { code: '23514', constraint: 'message_place' };
  await expect(db.query('INSERT INTO room_messages DEFAULT VALUES')).rejects.toMatchObject(misplaced);
  await expect(db.query(`WITH g AS (
      INSERT INTO study_groups(owner_user_id,name,icon,color,time_zone)
      SELECT id,'Both','book','blue','UTC' FROM users LIMIT 1 RETURNING id
    ) INSERT INTO room_messages(room_id,group_id,body) SELECT r.id,g.id,'x' FROM study_rooms r,g`)).rejects
    .toMatchObject(misplaced);
  await expect(db.query('INSERT INTO room_messages(room_id,message_type) SELECT id,NULL FROM study_rooms')).rejects
    .toMatchObject({ code: '23502', column: 'message_type' });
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
        let human: Awaited<ReturnType<typeof humanMessages>> = [];
        if (suffix === 'adopted') {
          await populate(db);
          human = await humanMessages(db);
          expect(human.map((row) => row.body))
            .toEqual(['human', 'normal', 'repair', 'reply to ai', 'reply to human', 'system']);
        }
        migrate(url.href);
        schemas.push(await schema(db));
        const history = async () => (await db.query('SELECT * FROM pgmigrations ORDER BY id')).rows;
        const before = await history();
        expect(before.map(row => row.name + '.sql')).toEqual(files);
        expect(files).toEqual(expect.arrayContaining([
          '0006_remove-ai-leftovers.sql', '0007_client-message-id.sql',
        ]));
        if (suffix === 'adopted') {
          await checkRepair(db);
          await checkAiLeftovers(db, human);
          await checkClientMessageId(db);
          await checkMessageGuards(db);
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
