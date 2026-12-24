import pg from 'pg';
import { afterAll, expect, test } from 'vitest';
import { createSessionsModule } from '../../../src/modules/sessions/index.ts';
import { createIdentityModule } from '../../../src/modules/identity/index.ts';
import { createPool } from '../../../src/platform/db.ts';
import { databaseUrl } from '../../helpers/env.ts';

const db = new pg.Pool({ connectionString: databaseUrl });
const pool = createPool(databaseUrl, false);
afterAll(() => Promise.all([db.end(), pool.end()]));

const sessions = createSessionsModule({ pool, rooms: {} } as unknown as Parameters<typeof createSessionsModule>[0]);
const identity = createIdentityModule({ pool, config: {} } as unknown as Parameters<typeof createIdentityModule>[0]);

const insert = async (sql: string, values: unknown[]) => (await db.query(sql + ' RETURNING id', values)).rows[0].id;
const user = () => insert('INSERT INTO users(email) VALUES ($1)', [crypto.randomUUID() + '@study.test']);
const room = () => insert("INSERT INTO study_rooms(title,slug) VALUES ('Study',$1)", [crypto.randomUUID()]);

test.each([
  ['America/Havana', '2025-11-02T04:00Z'],
  ['Atlantic/Azores', '2025-10-26T00:00Z'],
])('%s starts at the earlier midnight', async (zone, midnight) => {
  const id = await user();
  const session = await insert('INSERT INTO room_sessions(room_id,started_at) VALUES ($1,$2)', [await room(), midnight]);
  await db.query(`INSERT INTO session_participants(session_id,user_id,joined_at,left_at,last_seen_at)
    SELECT $1,$2,t-interval '10 minutes',t+interval '40 minutes',t+interval '40 minutes'
    FROM (SELECT $3::timestamptz t) s`, [session, id, midnight]);
  expect((await sessions.studyDays(id, zone, null)).map(d => d.studyMinutes)).toEqual([10, 40]);
  expect((await sessions.studyDays(id, zone, new Date(midnight))).map(d => d.studyMinutes)).toEqual([40]);
});

test.each(['CET','EET','WET','IST','PST'])('rejects ambiguous %s', async zone => {
  const id = await user();
  await db.query('INSERT INTO user_profiles(user_id,username,timezone) VALUES ($1,$2,$3)',
    [id, 'z' + id.slice(0,8), zone]);
  expect(await identity.timeZone(id)).toBe('UTC');
});

test('rebuild reports refusal without connection details', async () => {
  const { spawnSync } = await import('node:child_process');
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/rebuild-progress.ts'], {
    env: { ...process.env, DATABASE_URL: 'postgres://hidden:secret@localhost:1/test', REDIS_URL: process.env.TEST_REDIS_URL },
    encoding: 'utf8',
  });
  expect(result.status).toBe(1);
  expect(result.stderr.trim()).toBe('Rebuild failed: ECONNREFUSED');
});
