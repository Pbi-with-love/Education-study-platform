import { transactional, type Pool, type Database } from '../../platform/db.ts';
type Id = { id: string };

function methods(db: Database) {
  return {
    places(roomId: string, userId: string) {
      return db.query<{ count: number; inside: boolean }>(
        `SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE p.user_id = $2) > 0 AS inside
         FROM room_sessions s JOIN session_participants p ON p.session_id = s.id
         WHERE s.room_id = $1 AND s.ended_at IS NULL AND p.left_at IS NULL`,
        [roomId, userId],
      );
    },
    activeSession(roomId: string) {
      return db.query<Id>(
        `
        SELECT id
        FROM room_sessions
        WHERE room_id = $1
          AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1
      `,
        [roomId],
      );
    },
    openSession(roomId: string, userId: string, title: string, mode: string) {
      return db.query<Id>(
        `
          INSERT INTO room_sessions (
            room_id,
            started_by_user_id,
            title,
            session_mode,
            started_at,
            ai_summary_status
          )
          VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP, 'none')
          ON CONFLICT (room_id) WHERE ended_at IS NULL DO NOTHING
          RETURNING id
        `,
        [roomId, userId, title, mode],
      );
    },
    insertAttendance(sessionId: string, userId: string, role: string) {
      return db.query<Record<string, never>>(
        `
          INSERT INTO session_participants (
            session_id,
            user_id,
            joined_at,
            participation_role
          )
          VALUES ($1, $2, CURRENT_TIMESTAMP, $3)
          ON CONFLICT (session_id, user_id) WHERE left_at IS NULL DO NOTHING
        `,
        [sessionId, userId, role],
      );
    },
    leaveSession(sessionId: string, userId: string) {
      return db.query<Record<string, never>>(
        `
      UPDATE session_participants
      SET left_at = clock_timestamp()
      WHERE session_id = $1
        AND user_id = $2
        AND left_at IS NULL
    `,
        [sessionId, userId],
      );
    },
    endSessions(roomId: string) {
      return db.query<Record<string, never>>(
        `UPDATE room_sessions SET ended_at = clock_timestamp() WHERE room_id = $1 AND ended_at IS NULL`,
        [roomId],
      );
    },
    leaveAll(roomId: string, userId?: string) {
      return db.query<Record<string, never>>(
        `
        UPDATE session_participants
        SET left_at = clock_timestamp()
        WHERE session_id IN (
          SELECT id FROM room_sessions WHERE room_id = $1
        )
          AND left_at IS NULL AND ($2::uuid IS NULL OR user_id = $2)
      `,
        [roomId, userId],
      );
    },
    startCycle(
      roomId: string,
      sessionId: string | null,
      userId: string,
      type: string,
      duration: number,
    ) {
      return db.query<{ id: string }>(
        `INSERT INTO pomodoro_cycles (room_id, session_id, started_by_user_id, cycle_type, duration_minutes, sync_status)
           VALUES ($1, $2, $3, $4, $5, 'running')
           RETURNING id`,
        [roomId, sessionId, userId, type, duration],
      );
    },
    completeCycle(cycleId: string) {
      return db.query<Record<string, never>>(
        `UPDATE pomodoro_cycles SET sync_status='completed', ended_at=clock_timestamp() WHERE id=$1`,
        [cycleId],
      );
    },
    pauseCycle(cycleId: string) {
      return db.query<Record<string, never>>(
        `UPDATE pomodoro_cycles SET sync_status='paused' WHERE id=$1`,
        [cycleId],
      );
    },
    resumeCycle(cycleId: string) {
      return db.query<Record<string, never>>(
        `UPDATE pomodoro_cycles SET sync_status='running' WHERE id=$1`,
        [cycleId],
      );
    },
    cancelCycle(cycleId: string) {
      return db.query<Record<string, never>>(
        `UPDATE pomodoro_cycles SET sync_status='cancelled', ended_at=clock_timestamp() WHERE id=$1`,
        [cycleId],
      );
    },
    durations(userId: string) {
      return db.query<{ date: string; minutes: string }>(
        `SELECT to_char(DATE(joined_at), 'YYYY-MM-DD') AS date,
              ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, NOW()) - joined_at)) / 60)) AS minutes
       FROM session_participants
       WHERE user_id = $1
       GROUP BY DATE(joined_at)
       ORDER BY date DESC LIMIT 7`,
        [userId],
      );
    },
    total(userId: string) {
      return db.query<{ total_minutes: string }>(
        `SELECT COALESCE(ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, NOW()) - joined_at)) / 60)), 0) AS total_minutes
     FROM session_participants WHERE user_id = $1`,
        [userId],
      );
    },

    busy() {
      return db.query<{ room_id: string }>(`SELECT DISTINCT rs.room_id FROM room_sessions rs
JOIN session_participants sp ON sp.session_id=rs.id
WHERE rs.ended_at IS NULL AND sp.left_at IS NULL`);
    },
    live(ids: string[]) {
      return db.query<Id & { room_id: string; count: string }>(
        `SELECT rs.id,rs.room_id,COUNT(sp.id) AS count FROM room_sessions rs
LEFT JOIN session_participants sp ON sp.session_id=rs.id AND sp.left_at IS NULL
WHERE rs.ended_at IS NULL AND rs.room_id=ANY($1)
GROUP BY rs.id`,
        [ids],
      );
    },
  };
}
export function createSessionRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type SessionRepository = ReturnType<typeof createSessionRepository>;
