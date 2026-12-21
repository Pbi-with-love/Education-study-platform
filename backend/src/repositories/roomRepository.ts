import { transactional, type Database } from '../db.ts';
import type { Pool } from 'pg';
type Id = { id: string };
export interface RoomRow extends Id {
  title: string;
  slug: string;
  description: string | null;
  room_type: string;
  difficulty_level: string;
  visibility: string;
  status: string;
  host_user_id: string;
  host_name?: string | null;
  topic_name?: string | null;
  participant_count?: string | number;
  joined_at?: Date;
  last_joined_at?: Date;
  cover_image_url: string | null;
  active_session_id?: string | null;
  created_at: Date;
}
function methods(db: Database) {
  return {
    member(roomId: string, userId: string) {
      return db.query<Id>(
        `
      SELECT id
      FROM room_members
      WHERE room_id = $1
        AND user_id = $2
      LIMIT 1
    `,
        [roomId, userId],
      );
    },
    updateMember(roomId: string, userId: string, role: string) {
      return db.query<Record<string, never>>(
        `
        UPDATE room_members
        SET
          role = $3,
          member_status = 'active',
          last_joined_at = CURRENT_TIMESTAMP
        WHERE room_id = $1
          AND user_id = $2
      `,
        [roomId, userId, role],
      );
    },
    insertMember(roomId: string, userId: string, role: string) {
      return db.query<Record<string, never>>(
        `
      INSERT INTO room_members (
        room_id,
        user_id,
        role,
        member_status,
        joined_at,
        last_joined_at
      )
      VALUES ($1, $2, $3, 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `,
        [roomId, userId, role],
      );
    },
    publicRooms() {
      return db.query<RoomRow>(`
      SELECT
        sr.id,
        sr.title,
        sr.slug,
        sr.description,
        sr.room_type,
        sr.difficulty_level,
        sr.visibility,
        sr.status,
        sr.host_user_id,
        sr.cover_image_url,
        sr.created_at,
        up.display_name AS host_name,
        t.name AS topic_name,
        rs.id AS active_session_id,
        COALESCE((
          SELECT COUNT(*)
          FROM session_participants sp
          WHERE sp.session_id = rs.id
            AND sp.left_at IS NULL
        ), 0) AS participant_count
      FROM study_rooms sr
      LEFT JOIN user_profiles up ON up.user_id = sr.host_user_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      LEFT JOIN LATERAL (
        SELECT id
        FROM room_sessions
        WHERE room_id = sr.id AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1
      ) rs ON true
      WHERE sr.visibility = 'public'
        AND sr.status = 'active'
      ORDER BY participant_count DESC, sr.created_at DESC
      LIMIT 12
    `);
    },
    history(userId: string) {
      return db.query<RoomRow>(
        `
      SELECT
        sr.id,
        sr.title,
        sr.slug,
        sr.description,
        sr.room_type,
        sr.difficulty_level,
        sr.visibility,
        sr.status,
        sr.host_user_id,
        sr.cover_image_url,
        sr.created_at,
        rm.joined_at,
        rm.last_joined_at,
        up.display_name AS host_name,
        t.name AS topic_name,
        rs.id AS active_session_id,
        COALESCE((
          SELECT COUNT(*)
          FROM session_participants sp
          WHERE sp.session_id = rs.id
            AND sp.left_at IS NULL
        ), 0) AS participant_count
      FROM room_members rm
      JOIN study_rooms sr ON sr.id = rm.room_id
      LEFT JOIN user_profiles up ON up.user_id = sr.host_user_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      LEFT JOIN LATERAL (
        SELECT id
        FROM room_sessions
        WHERE room_id = sr.id AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1
      ) rs ON true
      WHERE rm.user_id = $1
      ORDER BY rm.last_joined_at DESC
      LIMIT 8
    `,
        [userId],
      );
    },
    insertRoom(
      userId: string,
      title: string,
      slug: string,
      description: string | null,
      roomType: string,
      difficulty: string,
    ) {
      return db.query<RoomRow>(
        `
        INSERT INTO study_rooms (
          host_user_id,
          title,
          slug,
          description,
          room_type,
          difficulty_level,
          visibility,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'public', 'active')
        RETURNING *
      `,
        [userId, title, slug, description, roomType, difficulty],
      );
    },
    upsertTopic(slug: string, name: string) {
      return db.query<Id & { name: string }>(
        `
          INSERT INTO topics (slug, name, category)
          VALUES ($1, $2, 'programming')
          ON CONFLICT (slug)
          DO UPDATE SET name = EXCLUDED.name
          RETURNING id, name
        `,
        [slug, name],
      );
    },
    linkTopic(roomId: string, topicId: string) {
      return db.query<Record<string, never>>(
        `
          INSERT INTO room_topics (room_id, topic_id, is_primary)
          VALUES ($1, $2, true)
          ON CONFLICT (room_id, topic_id)
          DO UPDATE SET is_primary = true
        `,
        [roomId, topicId],
      );
    },
    startSession(roomId: string, userId: string, title: string, mode: string) {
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
        RETURNING id
      `,
        [roomId, userId, title, mode],
      );
    },
    insertHost(sessionId: string, userId: string) {
      return db.query<Record<string, never>>(
        `
        INSERT INTO session_participants (
          session_id,
          user_id,
          joined_at,
          participation_role
        )
        VALUES ($1, $2, CURRENT_TIMESTAMP, 'host')
      `,
        [sessionId, userId],
      );
    },
    roomDetails(roomId: string) {
      return db.query<RoomRow>(
        `
        SELECT
          sr.*,
          up.display_name AS host_name,
          t.name AS topic_name
        FROM study_rooms sr
        LEFT JOIN user_profiles up ON up.user_id = sr.host_user_id
        LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
        LEFT JOIN topics t ON t.id = rt.topic_id
        WHERE sr.id = $1
        LIMIT 1
      `,
        [roomId],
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
    openSession(roomId: string, userId: string, title: string) {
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
          VALUES ($1, $2, $3, 'focus', CURRENT_TIMESTAMP, 'none')
          RETURNING id
        `,
        [roomId, userId, title],
      );
    },
    activeParticipant(sessionId: string, userId: string) {
      return db.query<Id>(
        `
        SELECT id
        FROM session_participants
        WHERE session_id = $1
          AND user_id = $2
          AND left_at IS NULL
        LIMIT 1
      `,
        [sessionId, userId],
      );
    },
    insertViewer(sessionId: string, userId: string) {
      return db.query<Record<string, never>>(
        `
          INSERT INTO session_participants (
            session_id,
            user_id,
            joined_at,
            participation_role
          )
          VALUES ($1, $2, CURRENT_TIMESTAMP, 'viewer')
        `,
        [sessionId, userId],
      );
    },
    messages(roomId: string) {
      return db.query<
        Id & {
          body: string;
          message_type: string;
          created_at: Date;
          sender_user_id: string | null;
          display_name: string | null;
          username: string | null;
          avatar_url: string | null;
        }
      >(
        `
        SELECT
          rm.id,
          rm.body,
          rm.message_type,
          rm.created_at,
          rm.sender_user_id,
          up.display_name,
          up.username,
          up.avatar_url
        FROM room_messages rm
        LEFT JOIN user_profiles up ON up.user_id = rm.sender_user_id
        WHERE rm.room_id = $1
          AND rm.deleted_at IS NULL
        ORDER BY rm.created_at DESC
        LIMIT 50
      `,
        [roomId],
      );
    },
    roomCount(userId: string) {
      return db.query<{ count: string }>(
        `SELECT COUNT(DISTINCT room_id) as count FROM room_members WHERE user_id = $1`,
        [userId],
      );
    },
    upsertAchievement(code: string, name: string, description: string, rarity: string, count: number) {
      return db.query<Id>(
        `INSERT INTO achievements (code, name, description, rarity, condition_type, condition_value)
           VALUES ($1, $2, $3, $4, 'rooms', $5)
           ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code
           RETURNING id`,
        [code, name, description, rarity, count],
      );
    },
    award(userId: string, achievementId: string) {
      return db.query<Id>(
        `INSERT INTO user_achievements (user_id, achievement_id)
           VALUES ($1, $2)
           ON CONFLICT (user_id, achievement_id) DO NOTHING
           RETURNING id`,
        [userId, achievementId],
      );
    },
    leaveSession(sessionId: string, userId: string) {
      return db.query<Record<string, never>>(
        `
      UPDATE session_participants
      SET left_at = CURRENT_TIMESTAMP
      WHERE session_id = $1
        AND user_id = $2
        AND left_at IS NULL
    `,
        [sessionId, userId],
      );
    },
    touchMember(roomId: string, userId: string) {
      return db.query<Record<string, never>>(
        `
      UPDATE room_members
      SET last_joined_at = CURRENT_TIMESTAMP
      WHERE room_id = $1
        AND user_id = $2
    `,
        [roomId, userId],
      );
    },
    findRoom(roomId: string) {
      return db.query<RoomRow>(`SELECT * FROM study_rooms WHERE id = $1 LIMIT 1`, [roomId]);
    },
    archive(roomId: string) {
      return db.query<Record<string, never>>(`UPDATE study_rooms SET status = 'archived' WHERE id = $1`, [
        roomId,
      ]);
    },
    endSessions(roomId: string) {
      return db.query<Record<string, never>>(
        `UPDATE room_sessions SET ended_at = CURRENT_TIMESTAMP WHERE room_id = $1 AND ended_at IS NULL`,
        [roomId],
      );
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
    knowledgeFeed() {
      return db.query<
        Id & {
          body: string;
          created_at: Date;
          message_type: string;
          room_id: string;
          room_title: string;
          sender_name: string | null;
          reaction_count: string;
        }
      >(`SELECT rm.id, rm.body, rm.created_at, rm.message_type, rm.room_id,
            sr.title AS room_title,
            up.display_name AS sender_name,
            COUNT(mr.user_id) AS reaction_count
     FROM room_messages rm
     LEFT JOIN study_rooms sr ON sr.id = rm.room_id
     LEFT JOIN user_profiles up ON up.user_id = rm.sender_user_id
     LEFT JOIN message_reactions mr ON mr.message_id = rm.id
     WHERE rm.deleted_at IS NULL
       AND rm.message_type IN ('ai', 'text')
     GROUP BY rm.id, sr.title, up.display_name
     HAVING COUNT(mr.user_id) >= 1 OR rm.message_type = 'ai'
     ORDER BY reaction_count DESC, rm.created_at DESC
     LIMIT 10`);
    },
  };
}
export function createRoomRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type RoomRepository = ReturnType<typeof createRoomRepository>;
