import type { Database } from '../platform/db.ts';
import type { AuthRow } from './authRepository.ts';
export function createRealtimeRepository(db: Database) {
  return {
    socketUser(userId: string) {
      return db.query<AuthRow>(
        `SELECT u.id, u.email, up.username, up.display_name, up.avatar_url, up.headline, up.level
     FROM users u LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE u.id = $1 LIMIT 1`,
        [userId],
      );
    },
    room(roomId: string) {
      return db.query<{ id: string; host_user_id: string; title: string; status: string }>(
        `SELECT id, host_user_id, title, status FROM study_rooms WHERE id = $1 LIMIT 1`,
        [roomId],
      );
    },
    persistChat(roomId: string, sessionId: string, userId: string, body: string) {
      return db.query<{ id: string; created_at: Date }>(
        `INSERT INTO room_messages (room_id, session_id, sender_user_id, message_type, body)
         VALUES ($1, $2, $3, 'text', $4) RETURNING id, created_at`,
        [roomId, sessionId, userId, body],
      );
    },
    addReaction(messageId: string, userId: string, reaction: string) {
      return db.query<Record<string, never>>(
        `INSERT INTO message_reactions (message_id, user_id, reaction_code)
           VALUES ($1, $2, $3)
           ON CONFLICT (message_id, user_id, reaction_code) DO NOTHING`,
        [messageId, userId, reaction],
      );
    },
    removeReaction(messageId: string, userId: string, reaction: string) {
      return db.query<Record<string, never>>(
        `DELETE FROM message_reactions
           WHERE message_id = $1 AND user_id = $2 AND reaction_code = $3`,
        [messageId, userId, reaction],
      );
    },
    startCycle(roomId: string, sessionId: string | null, userId: string, type: string, duration: number) {
      return db.query<{ id: string }>(
        `INSERT INTO pomodoro_cycles (room_id, session_id, started_by_user_id, cycle_type, duration_minutes, sync_status)
           VALUES ($1, $2, $3, $4, $5, 'running')
           RETURNING id`,
        [roomId, sessionId, userId, type, duration],
      );
    },
    completeCycle(cycleId: string) {
      return db.query<Record<string, never>>(
        `UPDATE pomodoro_cycles SET sync_status='completed', ended_at=CURRENT_TIMESTAMP WHERE id=$1`,
        [cycleId],
      );
    },
    pauseCycle(cycleId: string) {
      return db.query<Record<string, never>>(`UPDATE pomodoro_cycles SET sync_status='paused' WHERE id=$1`, [
        cycleId,
      ]);
    },
    resumeCycle(cycleId: string) {
      return db.query<Record<string, never>>(`UPDATE pomodoro_cycles SET sync_status='running' WHERE id=$1`, [
        cycleId,
      ]);
    },
    cancelCycle(cycleId: string) {
      return db.query<Record<string, never>>(
        `UPDATE pomodoro_cycles SET sync_status='cancelled', ended_at=CURRENT_TIMESTAMP WHERE id=$1`,
        [cycleId],
      );
    },
    archive(roomId: string) {
      return db.query<Record<string, never>>(`UPDATE study_rooms SET status = 'archived' WHERE id = $1`, [
        roomId,
      ]);
    },
    leaveAll(roomId: string) {
      return db.query<Record<string, never>>(
        `
        UPDATE session_participants
        SET left_at = CURRENT_TIMESTAMP
        WHERE session_id IN (
          SELECT id FROM room_sessions WHERE room_id = $1
        )
          AND left_at IS NULL
      `,
        [roomId],
      );
    },
    endSessions(roomId: string) {
      return db.query<Record<string, never>>(
        `UPDATE room_sessions SET ended_at = CURRENT_TIMESTAMP WHERE room_id = $1 AND ended_at IS NULL`,
        [roomId],
      );
    },
  };
}
export type RealtimeRepository = ReturnType<typeof createRealtimeRepository>;
