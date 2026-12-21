import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { expect, test } from 'vitest';
import { databaseUrl } from '../../helpers/env.ts';

const removed = [
  'whiteboards', 'whiteboard_events', 'user_weekly_summaries',
  'user_contributions', 'user_connections', 'topic_relations',
  'shared_notes', 'shared_note_revisions', 'room_invites',
  'room_daily_metrics', 'pomodoro_participants', 'notifications',
  'event_logs', 'direct_messages', 'direct_conversations',
  'direct_conversation_members', 'auth_accounts', 'ai_user_insights',
  'ai_stuck_signals', 'ai_room_summaries', 'ai_interactions',
];
const kept = [
  'users', 'user_profiles', 'user_settings',
  'topics', 'user_topic_progress', 'study_rooms',
  'room_topics', 'room_members', 'room_sessions',
  'session_participants', 'room_messages', 'message_reactions',
  'pomodoro_cycles', 'achievements', 'user_achievements',
  'activity_feed', 'user_daily_metrics',
];

function apply(...args: string[]) {
  const result = spawnSync(process.execPath, ['scripts/apply-schema.ts', ...args], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
  });
  expect(result.status, result.stderr).toBe(0);
}

test('dropping unused tables is repeatable and schema application preserves the removal', async () => {
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  async function checkTables() {
    const { rows } = await db.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
    );
    const names = rows.map((row) => row.table_name);
    expect(removed.filter((table) => names.includes(table))).toEqual([]);
    expect(names).toEqual(expect.arrayContaining(kept));
  }
  try {
    // Exercise the migration on a fresh test database as well as a legacy one.
    for (const table of removed) await db.query(`CREATE TABLE IF NOT EXISTS ${table} (id int)`);
    apply('scripts/drop-unused-tables.sql');
    apply('scripts/drop-unused-tables.sql');
    await checkTables();
    apply();
    await checkTables();
  } finally {
    await db.end();
  }
});
