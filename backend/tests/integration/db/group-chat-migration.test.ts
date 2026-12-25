import { readFileSync } from 'node:fs';
import { test, expect } from 'vitest';
import { db, register, createRoom } from '../../helpers/fixtures.ts';
import { createGroup } from '../../helpers/groups.ts';

test('legacy rows survive, message cannot have both places and report requires exactly one',async()=>{
  const owner=await register(), room=await createRoom(owner), group=await createGroup(owner);
  const c=await db.connect();
  try {
    await c.query('BEGIN');
    await c.query(`CREATE TEMP TABLE room_messages(id uuid PRIMARY KEY, room_id uuid, body text, created_at timestamptz, mentions text);
      CREATE TEMP TABLE reports(id uuid PRIMARY KEY, room_id uuid NOT NULL, reporter_user_id uuid, target_type text, target_id uuid, created_at timestamptz);
      CREATE TEMP TABLE study_groups(id uuid PRIMARY KEY);
      CREATE TEMP TABLE users(id uuid PRIMARY KEY)`);
    await c.query('INSERT INTO study_groups VALUES ($1)',[group.id]);
    await c.query("INSERT INTO room_messages VALUES ($1,$2,'old',clock_timestamp(),'legacy')",[owner.user.id,room.id]);
    await c.query("INSERT INTO reports VALUES ($1,$2,$1,'message',$1,clock_timestamp())",[owner.user.id,room.id]);
    const old=async()=> (await c.query('SELECT m.*,r.room_id AS reported FROM room_messages m CROSS JOIN reports r')).rows;
    const before=await old();
    await c.query(readFileSync(new URL('../../../migrations/0020_group-chat.sql',import.meta.url),'utf8'));
    expect(await old()).toEqual([{...before[0],group_id:null}]);
    for(const sql of ['UPDATE room_messages SET group_id=$1','UPDATE reports SET group_id=$1','UPDATE reports SET room_id=NULL']) {
      await c.query('SAVEPOINT guard');
      await expect(c.query(sql,sql.includes('$1')?[group.id]:[])).rejects.toMatchObject({code:'23514'});
      await c.query('ROLLBACK TO guard');
    }
  } finally { await c.query('ROLLBACK'); c.release(); }
});

test('mentions by user and reports by group have an index of their own', async () => {
  const { rows } = await db.query(`SELECT indexdef FROM pg_indexes
    WHERE schemaname='public' AND tablename IN ('message_mentions','reports')`);
  const defs = rows.map(row => row.indexdef).join('\n');
  expect(defs).toContain('public.message_mentions USING btree (user_id)');
  expect(defs).toContain('public.reports USING btree (group_id)');
});
