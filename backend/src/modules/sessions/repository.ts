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
        LIMIT 1 FOR NO KEY UPDATE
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
          VALUES ($1, $2, $3, $4, clock_timestamp(), 'none')
          ON CONFLICT (room_id) WHERE ended_at IS NULL DO NOTHING
          RETURNING id
        `,
        [roomId, userId, title, mode],
      );
    },
    insertAttendance(sessionId: string, userId: string, role: string, refresh = false) {
      return db.query(
        `WITH stamp AS (SELECT clock_timestamp() AS t)
         INSERT INTO session_participants AS p (session_id,user_id,joined_at,last_seen_at,participation_role)
         SELECT $1,$2,t,t,$3 FROM stamp
         ON CONFLICT (session_id,user_id) WHERE left_at IS NULL
         DO UPDATE SET last_seen_at=EXCLUDED.last_seen_at
         WHERE $4 AND p.last_seen_at > p.joined_at`,
        [sessionId, userId, role, refresh],
      );
    },
    confirm(sessionId: string, userId: string) {
      return db.query<{ seen: boolean }>(
        `WITH stay AS (
           SELECT id,last_seen_at>joined_at AS seen FROM session_participants
           WHERE session_id=$1 AND user_id=$2 AND left_at IS NULL FOR NO KEY UPDATE
         )
         UPDATE session_participants p SET last_seen_at=clock_timestamp()
         FROM stay WHERE p.id=stay.id RETURNING stay.seen`, [sessionId, userId],
      );
    },
    heartbeat(sessions: string[], users: string[]) {
      return db.query(
        `WITH visible AS (
           SELECT p.id FROM session_participants p
           JOIN unnest($1::uuid[], $2::uuid[]) AS v(session_id,user_id)
             USING (session_id,user_id)
           WHERE p.left_at IS NULL FOR NO KEY UPDATE OF p SKIP LOCKED
         )
         UPDATE session_participants p SET last_seen_at=clock_timestamp()
         FROM visible WHERE p.id=visible.id`, [sessions, users],
      );
    },
    staleRooms(roomId?: string) {
      return db.query<{ room_id: string }>(
        `SELECT DISTINCT s.room_id FROM room_sessions s JOIN session_participants p ON p.session_id=s.id
         WHERE s.ended_at IS NULL AND p.left_at IS NULL AND ($1::uuid IS NULL OR s.room_id=$1)
           AND p.last_seen_at < clock_timestamp()-interval '30 seconds'`, [roomId],
      );
    },
    closeStays(sessionId: string, userId: string | undefined, staleOnly: boolean, visible: string[]) {
      return db.query<{ user_id: string; seen: boolean }>(
        `UPDATE session_participants
         SET left_at = CASE WHEN last_seen_at < clock_timestamp()-interval '30 seconds'
                            THEN last_seen_at ELSE clock_timestamp() END
         WHERE session_id=$1 AND left_at IS NULL AND ($2::uuid IS NULL OR user_id=$2)
           AND (NOT $3 OR last_seen_at < clock_timestamp()-interval '30 seconds')
           AND user_id <> ALL($4::uuid[])
         RETURNING user_id,last_seen_at>joined_at AS seen`,
        [sessionId, userId, staleOnly, visible],
      );
    },
    endSession(sessionId: string) {
      return db.query(
        `UPDATE room_sessions s
         SET ended_at = GREATEST(started_at, COALESCE(
           (SELECT max(left_at) FROM session_participants WHERE session_id=s.id), clock_timestamp()))
         WHERE id=$1 AND ended_at IS NULL AND NOT EXISTS (
           SELECT 1 FROM session_participants WHERE session_id=s.id AND left_at IS NULL
         )`, [sessionId],
      );
    },
    openStays(roomId: string) {
      return db.query<{ session_id: string; user_id: string | null; seen: boolean }>(
        `SELECT s.id AS session_id, p.user_id, p.last_seen_at>p.joined_at AS seen
         FROM room_sessions s LEFT JOIN session_participants p ON p.session_id=s.id AND p.left_at IS NULL
         WHERE s.room_id=$1 AND s.ended_at IS NULL`, [roomId],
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
              ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, clock_timestamp()) - joined_at)) / 60)) AS minutes
       FROM session_participants
       WHERE user_id = $1
       GROUP BY DATE(joined_at)
       ORDER BY date DESC LIMIT 7`,
        [userId],
      );
    },
    total(userId: string) {
      return db.query<{ total_minutes: string }>(
        `SELECT COALESCE(ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, clock_timestamp()) - joined_at)) / 60)), 0) AS total_minutes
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
