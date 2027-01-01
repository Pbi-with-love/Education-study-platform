import { expect, test, vi } from 'vitest';
import { seatMethods } from '../../src/modules/sessions/repositories/seats.ts';
import { db, register } from '../helpers/fixtures.ts';

type Plan = {
  'Relation Name'?: string;
  'Actual Rows': number;
  'Actual Loops': number;
  'Rows Removed by Filter'?: number;
  Plans?: Plan[];
};

function staysRead(plan: Plan): number {
  const count = plan['Relation Name'] === 'session_participants'
    ? (plan['Actual Rows'] + (plan['Rows Removed by Filter'] ?? 0)) * plan['Actual Loops'] : 0;
  return count + (plan.Plans ?? []).reduce((total, child) => total + staysRead(child), 0);
}

test('study times find an old confirmed stay behind pending-only sessions without scanning the room history', async () => {
  const who = await register();
  const rooms = await db.query<{ id: string }>(`INSERT INTO study_rooms (title,slug)
    SELECT 'History','history-' || gen_random_uuid() FROM generate_series(1,9) RETURNING id`);
  const roomIds = rooms.rows.map(({ id }) => id);
  const [roomId] = roomIds;
  await db.query(`WITH sessions AS (
      INSERT INTO room_sessions (room_id, started_at, ended_at)
      SELECT $1,now()-interval '10 days'-i*interval '1 hour',now()-interval '10 days'-i*interval '1 hour'+interval '30 min'
      FROM generate_series(0,2000) i RETURNING id,started_at,ended_at
    )
    INSERT INTO session_participants (session_id,user_id,joined_at,last_seen_at,left_at)
    SELECT id,$2,started_at,ended_at,ended_at FROM sessions`, [roomId, who.user.id]);
  const pending = await db.query<{ id: string }>('INSERT INTO room_sessions (room_id) VALUES ($1) RETURNING id', [roomId]);
  await db.query(`INSERT INTO session_participants
    (session_id,user_id,room_id,seat_number,joined_at,last_seen_at)
    VALUES ($1,$2,$3,1,now(),now())`, [pending.rows[0].id, who.user.id, roomId]);
  const last = await db.query('SELECT max(ended_at) AS time FROM room_sessions WHERE room_id=$1', [roomId]);

  const spy = vi.spyOn(db, 'query');
  try {
    expect((await seatMethods(db).studyTimes(roomIds)).find(row => row.room_id === roomId)).toEqual({
      room_id: roomId, last_stay: last.rows[0].time, live: false, held: true,
    });
    const [query, args] = spy.mock.calls[0];
    const plan = await db.query('EXPLAIN (ANALYZE, FORMAT JSON) ' + query, args);
    expect(staysRead(plan.rows[0]['QUERY PLAN'][0].Plan)).toBeLessThan(30);
  } finally { spy.mockRestore(); }
});
