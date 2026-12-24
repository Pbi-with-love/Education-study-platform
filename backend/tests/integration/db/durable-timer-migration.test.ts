import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import pg from 'pg';
import { databaseUrl } from '../../helpers/env.ts';

test('upgrade cancels legacy live timers without credit and guards new timers', async () => {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    await db.query('BEGIN; CREATE SCHEMA timer_upgrade; SET LOCAL search_path=timer_upgrade, public');
    const dir = new URL('../../../migrations/', import.meta.url);
    const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
    const apply = (file: string) => db.query(readFileSync(new URL(file, dir), 'utf8').split(/^--\s*down migration/im)[0]);
    for (const file of files.slice(0, 4)) await apply(file);
    await db.query(`INSERT INTO study_rooms(title,slug) VALUES ('Test','test');
      INSERT INTO room_sessions(room_id) SELECT id FROM study_rooms;
      INSERT INTO pomodoro_cycles(room_id,cycle_type,duration_minutes,sync_status,started_at,ended_at)
      SELECT id,'focus',25,legacy_status,'2025-01-01',CASE WHEN legacy_status='completed' THEN '2025-01-02'::timestamptz END
      FROM study_rooms CROSS JOIN unnest(ARRAY['running','paused','completed' ]) AS v(legacy_status)`);
    const read = async () => (await db.query('SELECT * FROM pomodoro_cycles ORDER BY id')).rows;
    const before = await read();
    expect(files[4]).toBe('0005_durable-timer.sql');
    await apply(files[4]);
    expect(await read()).toEqual(before.map(row => ({ ...row, ends_at: null, remaining_ms: null,
      ...(row.sync_status === 'completed' ? {} : { sync_status: 'cancelled', ended_at: row.started_at }) })));
    expect((await db.query('SELECT * FROM pomodoro_segments')).rows).toEqual([]);
    expect((await db.query('SELECT phase FROM room_sessions')).rows).toEqual([{ phase: 'PROBLEM' }]);
    async function rejects(sql: string, code = '23514') {
      await db.query('SAVEPOINT guard');
      await expect(db.query(sql)).rejects.toMatchObject({ code });
      await db.query('ROLLBACK TO guard');
    }
    await rejects("UPDATE room_sessions SET phase='SUMMARY'");
    const insert = `INSERT INTO pomodoro_cycles(room_id,cycle_type,duration_minutes,sync_status,ends_at,remaining_ms)
      SELECT id,'focus',1,`;
    await rejects(insert + "'running',null,null FROM study_rooms");
    await rejects(insert + "'paused',null,null FROM study_rooms");
    await rejects(insert + "'paused',clock_timestamp(),1 FROM study_rooms");
    await rejects(insert + "'running',clock_timestamp(),1 FROM study_rooms");
    await db.query(insert + "'running',clock_timestamp(),null FROM study_rooms");
    await rejects(insert + "'paused',null,100 FROM study_rooms", '23505');
    const segment = "INSERT INTO pomodoro_segments(cycle_id,started_at) SELECT id,started_at FROM pomodoro_cycles WHERE sync_status='running'";
    await db.query(segment);
    await rejects(segment, '23505');
    await rejects("UPDATE pomodoro_segments SET ended_at=started_at-interval '1 second'");
    await db.query('DELETE FROM pomodoro_cycles');
    expect((await db.query('SELECT * FROM pomodoro_segments')).rows).toEqual([]);
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
});
