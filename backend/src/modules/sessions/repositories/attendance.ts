import type { RoomPhase, PomodoroCycleType } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';
type Id = { id: string };

export function attendanceMethods(db: Database) {
  return {
    async openSessionIds(ids: string[]) {
      const { rows } = await db.query<{ id: string }>('SELECT id FROM room_sessions WHERE id=ANY($1) AND ended_at IS NULL', [ids]);
      return new Set(rows.map(row => row.id));
    },
    async liveSessionIds(ids: string[]) {
      return (await db.query<Id>(`SELECT DISTINCT s.id FROM room_sessions s
        JOIN session_participants p ON p.session_id=s.id WHERE s.ended_at IS NULL AND p.user_id=ANY($1)`,
        [ids])).rows.map(row => row.id);
    },
    pendingSeatElsewhere(roomId: string, userId: string) {
      return db.query(
        `SELECT 1 FROM session_participants p JOIN room_sessions s ON s.id=p.session_id
         WHERE p.user_id=$2 AND s.room_id<>$1 AND s.ended_at IS NULL
           AND p.participation_role='viewer' AND p.left_at IS NULL AND p.last_seen_at=p.joined_at
           AND p.last_seen_at>=clock_timestamp()-interval '30 seconds'
         LIMIT 1`, [roomId, userId]);
    },
    places(roomId: string, userId: string) {
      return db.query<{ count: number; inside: boolean }>(
        `SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE p.user_id = $2) > 0 AS inside
         FROM room_sessions s JOIN session_participants p ON p.session_id = s.id
         WHERE s.room_id = $1 AND s.ended_at IS NULL AND p.left_at IS NULL`,
        [roomId, userId],
      );
    },
    activeSession(roomId: string) {
      return db.query<Id & { phase: RoomPhase }>(
        `
        SELECT id,phase
        FROM room_sessions
        WHERE room_id = $1
          AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1 FOR NO KEY UPDATE
      `,
        [roomId],
      );
    },
    lockStarted(userId: string) {
      return db.query(`SELECT id FROM room_sessions WHERE started_by_user_id=$1 AND ended_at IS NULL
        ORDER BY id FOR NO KEY UPDATE`, [userId]);
    },
    openRooms(userId: string) {
      return db.query<{ room_id: string }>(
        `SELECT DISTINCT s.room_id FROM room_sessions s JOIN session_participants p ON p.session_id=s.id
         WHERE s.ended_at IS NULL AND p.left_at IS NULL AND p.user_id=$1 ORDER BY s.room_id`, [userId]);
    },
    longestStay(roomId: string, users: string[]) {
      return db.query<{ user_id: string }>(
        `SELECT p.user_id FROM room_sessions s JOIN session_participants p ON p.session_id=s.id
         WHERE s.room_id=$1 AND s.ended_at IS NULL AND p.left_at IS NULL AND p.user_id=ANY($2)
         ORDER BY p.joined_at,p.user_id LIMIT 1`, [roomId, users]);
    },
    openSession(roomId: string, userId: string, title: string, mode: string) {
      return db.query<Id>(
        `
          INSERT INTO room_sessions (
            room_id,
            started_by_user_id,
            title,
            session_mode,
            started_at
          )
          VALUES ($1, $2, $3, $4, clock_timestamp())
          ON CONFLICT (room_id) WHERE ended_at IS NULL DO NOTHING
          RETURNING id
        `,
        [roomId, userId, title, mode],
      );
    },
    insertAttendance(sessionId: string, userId: string, role: string, refresh = false) {
      // xmax is 0 only for a new row, not for a stay that continues.
      return db.query<{ joined_at: Date; inserted: boolean }>(
        `WITH stamp AS (SELECT clock_timestamp() AS t)
         INSERT INTO session_participants AS p (session_id,user_id,joined_at,last_seen_at,participation_role)
         SELECT $1,$2,t,t,$3 FROM stamp
         ON CONFLICT (session_id,user_id) WHERE left_at IS NULL
         DO UPDATE SET last_seen_at=EXCLUDED.last_seen_at
         WHERE $4 AND p.last_seen_at > p.joined_at
         RETURNING joined_at,xmax=0 AS inserted`,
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
      return db.query<{ user_id: string; seen: boolean; joined_at: Date; left_at: Date }>(
        `UPDATE session_participants
         SET left_at = CASE WHEN last_seen_at < clock_timestamp()-interval '30 seconds'
                            THEN last_seen_at ELSE clock_timestamp() END
         WHERE session_id=$1 AND left_at IS NULL AND ($2::uuid IS NULL OR user_id=$2)
           AND (NOT $3 OR last_seen_at < clock_timestamp()-interval '30 seconds')
           AND user_id <> ALL($4::uuid[])
         RETURNING user_id,last_seen_at>joined_at AS seen,joined_at,left_at`,
        [sessionId, userId, staleOnly, visible],
      );
    },
    endSession(sessionId: string) {
      return db.query<{ phase: RoomPhase; ended_at: Date }>(
        `UPDATE room_sessions s
         SET ended_at = GREATEST(started_at, COALESCE(
           (SELECT max(left_at) FROM session_participants WHERE session_id=s.id), clock_timestamp()))
         WHERE id=$1 AND ended_at IS NULL AND NOT EXISTS (
           SELECT 1 FROM session_participants WHERE session_id=s.id AND left_at IS NULL
         ) RETURNING phase,ended_at`, [sessionId],
      );
    },
    controlStays(roomIds: string[]) {
      return db.query<{
        room_id: string; user_id: string; joined: number | null; away_ms: number;
      }>(
        `SELECT s.room_id,p.user_id,
           extract(epoch FROM min(p.joined_at) FILTER (WHERE p.left_at IS NULL))::float8 AS joined,
           extract(epoch FROM clock_timestamp()-max(coalesce(p.left_at,p.last_seen_at)))::float8*1000 AS away_ms
         FROM room_sessions s JOIN session_participants p ON p.session_id=s.id
         WHERE s.room_id=ANY($1) AND s.ended_at IS NULL GROUP BY s.room_id,p.user_id`, [roomIds],
      );
    },
    openStays(roomId: string) {
      return db.query<{ session_id: string; user_id: string | null; seen: boolean }>(
        `SELECT s.id AS session_id, p.user_id, p.last_seen_at>p.joined_at AS seen
         FROM room_sessions s LEFT JOIN session_participants p ON p.session_id=s.id AND p.left_at IS NULL
         WHERE s.room_id=$1 AND s.ended_at IS NULL`, [roomId],
      );
    },
    sessionExists(sessionId: string) {
      return db.query('SELECT id FROM room_sessions WHERE id=$1', [sessionId]);
    },
    openStaySince(userId: string) {
      return db.query<{ since: Date | null }>(
        'SELECT min(joined_at) AS since FROM session_participants WHERE user_id=$1 AND left_at IS NULL', [userId],
      );
    },
    sessionUserIds(sessionId: string) {
      return db.query<{ user_id: string }>(
        'SELECT DISTINCT user_id FROM session_participants WHERE session_id=$1 AND user_id IS NOT NULL', [sessionId],
      );
    },

    liveRooms() {
      return db.query<Id & { room_id: string; cycle_type: PomodoroCycleType | null }>(
        `SELECT s.id,s.room_id,c.cycle_type FROM room_sessions s
         LEFT JOIN pomodoro_cycles c ON c.session_id=s.id AND c.sync_status IN ('running','paused')
         WHERE s.ended_at IS NULL`,
      );
    },
  };
}
