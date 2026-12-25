import type { RoomPhase, PomodoroState, PomodoroCycleType } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';

export type TimerRow = {
  room_id: string;
  cycle_type: PomodoroCycleType;
  sync_status: PomodoroState['status'] | 'cancelled';
  ends_at: Date | null;
  remaining_ms: number | null;
};

export function pomodoroMethods(db: Database) {
  return {
    state(roomId: string) {
      return db.query<TimerRow & { session_id: string | null; phase: RoomPhase | null; stamp: Date }>(
        `SELECT clock_timestamp() AS stamp,s.id AS session_id,s.phase,c.room_id,c.cycle_type,c.sync_status,c.ends_at,c.remaining_ms
         FROM (SELECT $1::uuid AS id) r
         LEFT JOIN room_sessions s ON s.room_id=r.id AND s.ended_at IS NULL
         LEFT JOIN pomodoro_cycles c ON c.room_id=r.id AND c.session_id=s.id AND c.sync_status IN ('running','paused')`,
        [roomId],
      );
    },
    rhythm(roomId: string) {
      return db.query<{ phase: RoomPhase; ended: boolean; cycle_type: PomodoroCycleType | null }>(
        `SELECT s.phase, s.ended_at IS NOT NULL AS ended, c.cycle_type
         FROM room_sessions s LEFT JOIN pomodoro_cycles c ON c.session_id=s.id AND c.sync_status IN ('running','paused')
         WHERE s.room_id=$1 ORDER BY s.ended_at IS NULL DESC LIMIT 1`, [roomId],
      );
    },
    setPhase(roomId: string, phase: RoomPhase) {
      return db.query('UPDATE room_sessions SET phase=$2 WHERE room_id=$1 AND ended_at IS NULL', [roomId, phase]);
    },
    startCycle(roomId: string, userId: string, type: PomodoroCycleType, duration: number) {
      return db.query<TimerRow>(
        `WITH session AS (
           SELECT id FROM room_sessions WHERE room_id=$1 AND ended_at IS NULL FOR NO KEY UPDATE
         ), stamp AS (SELECT id,clock_timestamp() AS t FROM session), started AS (
           INSERT INTO pomodoro_cycles(room_id,session_id,started_by_user_id,cycle_type,duration_minutes,started_at,ends_at)
           SELECT $1,id,$2,$3,ceil($4::float8)::int,t,t+$4*interval '1 minute' FROM stamp
           ON CONFLICT (room_id) WHERE sync_status IN ('running','paused') DO NOTHING RETURNING *
         ), opened AS (
           INSERT INTO pomodoro_segments(cycle_id,started_at) SELECT id,started_at FROM started
         ) SELECT * FROM started`, [roomId, userId, type, duration],
      );
    },
    async changeCycle(roomId: string, action: 'pause' | 'resume' | 'cancel') {
      const result = await db.query<TimerRow & { id: string; moment: string }>(
        `WITH live AS (
           SELECT id FROM pomodoro_cycles WHERE room_id=$1 AND sync_status IN ('running','paused')
           FOR NO KEY UPDATE
         ), stamp AS (SELECT id,clock_timestamp() AS t FROM live)
           UPDATE pomodoro_cycles c SET
             sync_status=CASE $2 WHEN 'pause' THEN 'paused' WHEN 'resume' THEN 'running' ELSE 'cancelled' END,
             remaining_ms=CASE WHEN $2='pause' THEN round(extract(epoch FROM ends_at-t)*1000)::int END,
             ends_at=CASE WHEN $2='resume' THEN t+remaining_ms*interval '1 ms' END,
             ended_at=CASE WHEN $2='cancel' THEN t END
           FROM stamp WHERE c.id=stamp.id AND (
             (sync_status='running' AND ends_at>t AND $2 IN ('pause','cancel')) OR
             (sync_status='paused' AND $2 IN ('resume','cancel'))
           ) RETURNING c.*,t::text AS moment`, [roomId, action],
      );
      // A concurrent resume can insert a segment while we wait on the cycle lock.
      // Use a fresh statement snapshot, retaining the exact Postgres timestamp.
      const row = result.rows[0];
      if (row) {
        await db.query(action === 'resume'
          ? 'INSERT INTO pomodoro_segments(cycle_id,started_at) VALUES ($1,$2)'
          : 'UPDATE pomodoro_segments SET ended_at=$2 WHERE cycle_id=$1 AND ended_at IS NULL',
        [row.id, row.moment]);
      }
      return result;
    },
    lockCycle(roomId: string) {
      return db.query(
        `SELECT id FROM pomodoro_cycles WHERE room_id=$1 AND sync_status IN ('running','paused')
         FOR NO KEY UPDATE`, [roomId],
      );
    },
    dueRooms() {
      return db.query<{ room_id: string }>(
        "SELECT room_id FROM pomodoro_cycles WHERE sync_status='running' AND ends_at<=clock_timestamp()",
      );
    },
    async completeDueCycles(roomId?: string) {
      const result = await db.query<{
        id: string; room_id: string; session_id: string; cycle_type: PomodoroCycleType; started_at: Date; ended_at: Date;
      }>(
        `UPDATE pomodoro_cycles SET sync_status='completed',ended_at=ends_at
         WHERE sync_status='running' AND ends_at<=clock_timestamp() AND ($1::uuid IS NULL OR room_id=$1)
         RETURNING id,room_id,session_id,cycle_type,started_at,ended_at`, [roomId],
      );
      if (result.rowCount) await db.query(
        `UPDATE pomodoro_segments p SET ended_at=c.ends_at FROM pomodoro_cycles c
         WHERE p.cycle_id=c.id AND c.id=ANY($1) AND p.ended_at IS NULL`,
        [result.rows.map(row => row.id)],
      );
      return result;
    },
    async cancelSessionCycle(sessionId: string) {
      const result = await db.query<{ id: string }>(
        `UPDATE pomodoro_cycles c SET sync_status='cancelled', ended_at=greatest(c.started_at,s.ended_at)
         FROM room_sessions s WHERE s.id=$1 AND c.session_id=s.id AND c.sync_status IN ('running','paused')
         RETURNING c.id`, [sessionId],
      );
      // A second statement sees a segment opened while the first one waited for the cycle.
      if (result.rowCount) await db.query(
        `UPDATE pomodoro_segments p SET ended_at=greatest(p.started_at,c.ended_at) FROM pomodoro_cycles c
         WHERE p.cycle_id=c.id AND c.id=ANY($1) AND p.ended_at IS NULL`,
        [result.rows.map(row => row.id)],
      );
      return result;
    },
  };
}
