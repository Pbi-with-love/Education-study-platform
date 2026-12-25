import { expect, test } from 'vitest';
import { createRoom, db, register } from '../../helpers/fixtures.ts';
import { drain } from '../../helpers/events.ts';
import { createContainer } from '../../../src/main/container.ts';
import { config } from '../../../src/platform/config.ts';

test('live equals clean rebuild, repeat preserves timestamps, old awards backfill silently', async () => {
  const who = await register();
  const id = who.user.id;
  const room = await createRoom(who, 'Circuits');
  // Fixed times: a stay measured from now spans two UTC days shortly before midnight.
  await db.query(`UPDATE session_participants SET joined_at='2025-03-10T10:00Z',left_at='2025-03-10T10:42Z',
    last_seen_at='2025-03-10T10:42Z' WHERE session_id=$1`, [room.activeSessionId]);
  await db.query(`UPDATE domain_events SET payload='{"joinedAt":"2025-03-10T10:00Z"}' WHERE user_id=$1`, [id]);
  await drain();
  const tables = ['user_daily_metrics','user_topic_progress','activity_feed','user_achievements'];
  async function snapshot(clean: boolean) {
    return Promise.all(tables.map(async table => (await db.query(
      `SELECT to_jsonb(t)-'id'-'updated_at' - CASE WHEN $2 THEN 'earned_at' ELSE '' END
       - CASE WHEN $2 AND to_jsonb(t)->>'activity_type'='achievement_earned' THEN 'created_at' ELSE '' END AS data
       FROM ${table} t WHERE user_id=$1 ORDER BY data`, [id, clean])).rows));
  }
  const live = await snapshot(true);
  expect(live.map(rows => rows.length)).toEqual([1,1,2,1]);
  const count = async () => (await db.query("SELECT id FROM domain_events WHERE type='achievement.unlocked' ORDER BY id")).rows;
  const before = await count();
  const container = createContainer(config);
  try {
    for (const table of tables) await db.query('DELETE FROM ' + table + ' WHERE user_id=$1', [id]);
    await container.rebuildProgress();
    expect(await snapshot(true)).toEqual(live);
    const all = await snapshot(false);
    await container.rebuildProgress();
    expect(await snapshot(false)).toEqual(all);
    await db.query("UPDATE user_achievements SET earned_at='2020-01-01Z' WHERE user_id=$1", [id]);
    await db.query("DELETE FROM activity_feed WHERE user_id=$1 AND activity_type='achievement_earned'", [id]);
    await container.rebuildProgress();
    expect((await db.query(`SELECT source_key,summary,metadata FROM activity_feed f JOIN user_achievements a
      ON a.achievement_id=f.entity_id AND a.user_id=f.user_id AND a.earned_at=f.created_at
      WHERE f.user_id=$1 AND f.actor_user_id=$1 AND entity_type='achievement'`, [id])).rows)
      .toEqual([{ source_key: 'achievement:first_room', summary: 'Earned "First Step"',
        metadata: { code: 'first_room', rarity: 'common' } }]);
    expect(await count()).toEqual(before);
  } finally {
    await container.closeStores();
  }
}, 90000);

test('merged focus, messages and historical streak award together on join', async () => {
  const who = await register();
  const id = who.user.id;
  const room = await createRoom(who);
  const session = room.activeSessionId;
  await db.query(`UPDATE session_participants SET joined_at='2025-01-01T00:00Z',left_at='2025-01-08T00:00Z'
    WHERE session_id=$1`, [session]);
  await db.query(`WITH cycles AS (
    INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,sync_status,ends_at,ended_at)
    SELECT $1,$2,'focus',600,t,'completed',t+interval '10 hours',t+interval '10 hours'
    FROM generate_series('2025-01-01T00:00Z'::timestamptz,'2025-01-07T00:00Z',interval '1 day') t
    RETURNING id,started_at,ended_at)
    INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) SELECT * FROM cycles`, [room.id, session]);
  await db.query(`INSERT INTO room_messages(room_id,session_id,sender_user_id,body,message_type)
    SELECT $1,$2,$3,'hello','text' FROM generate_series(1,50)`, [room.id, session, id]);
  await db.query(`UPDATE domain_events SET payload='{"joinedAt":"2025-01-01T00:00Z"}' WHERE user_id=$1`, [id]);
  await drain();
  expect((await db.query(`SELECT code FROM user_achievements u JOIN achievements a ON a.id=u.achievement_id
    WHERE user_id=$1 ORDER BY code`, [id])).rows.map(r => r.code)).toEqual([
    'first_room','focus_10_hours','focus_50_hours','messages_50','streak_3','streak_7',
  ]);
  expect((await db.query("SELECT metadata FROM activity_feed WHERE user_id=$1 AND entity_id=$2", [id, session])).rows)
    .toEqual([{ metadata: { roomId: room.id, studyMinutes: 10080, focusMinutes: 4200 } }]);
});
