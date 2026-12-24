import { transactional, type Pool, type Database } from '../../platform/db.ts';
type Id = { id: string };
export interface RoomRow extends Id {
  title: string;
  slug: string;
  description: string | null;
  room_type: string;
  difficulty_level: string;
  visibility: string;
  max_capacity?: number;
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
    upsertMember(roomId: string, userId: string, role: string) {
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
      ON CONFLICT (room_id, user_id) DO UPDATE
      SET member_status = 'active', last_joined_at = EXCLUDED.last_joined_at
    `,
        [roomId, userId, role],
      );
    },
    publicRooms(busyIds: string[]) {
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
        sr.max_capacity,
        sr.status,
        sr.host_user_id,
        sr.cover_image_url,
        sr.created_at,
        t.name AS topic_name
      FROM study_rooms sr
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      WHERE sr.visibility = 'public'
        AND sr.status = 'active'
      AND (sr.id=ANY($1) OR sr.id IN (
        SELECT id FROM study_rooms WHERE visibility='public' AND status='active'
        ORDER BY created_at DESC LIMIT 12
      ))
      ORDER BY sr.created_at DESC
    `,
        [busyIds],
      );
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
        sr.max_capacity,
        sr.status,
        sr.host_user_id,
        sr.cover_image_url,
        sr.created_at,
        rm.joined_at,
        rm.last_joined_at,
        t.name AS topic_name
      FROM room_members rm
      JOIN study_rooms sr ON sr.id = rm.room_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      WHERE rm.user_id = $1 AND rm.member_status = 'active'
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
      visibility: string,
      maxCapacity: number,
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
          max_capacity,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
        RETURNING *
      `,
        [userId, title, slug, description, roomType, difficulty, visibility, maxCapacity],
      );
    },
    upsertTopic(slug: string, name: string, rename: boolean) {
      return db.query<Id & { name: string }>(
        `
          INSERT INTO topics (slug, name, category)
          VALUES ($1, $2, 'programming')
          ON CONFLICT (slug)
          DO UPDATE SET name = CASE WHEN $3 THEN EXCLUDED.name ELSE topics.name END
          RETURNING id, name
        `,
        [slug, name, rename],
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
    lockForEntry(roomId: string) {
      return db.query<RoomRow & { max_capacity: number }>(
        `
        SELECT
          sr.*,
          t.name AS topic_name
        FROM study_rooms sr
        LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
        LEFT JOIN topics t ON t.id = rt.topic_id
        WHERE sr.id = $1
        FOR NO KEY UPDATE OF sr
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
    membership(roomId: string, userId: string) {
      return db.query<{ member_status: string }>(
        'SELECT member_status FROM room_members WHERE room_id = $1 AND user_id = $2',
        [roomId, userId],
      );
    },
    publicRoomIds() {
      return db.query<Id>(
        "SELECT id FROM study_rooms WHERE visibility='public' AND status IN ('active', 'archived')",
      );
    },
    findRoom(roomId: string) {
      return db.query<RoomRow>(`SELECT * FROM study_rooms WHERE id = $1 LIMIT 1`, [roomId]);
    },
    archive(roomId: string) {
      return db.query<Record<string, never>>(
        `UPDATE study_rooms SET status = 'archived' WHERE id = $1`,
        [roomId],
      );
    },
    lastSession(userId: string) {
      return db.query<{
        id: string;
        title: string;
        slug: string;
        description: string | null;
        room_type: string;
        status: string;
        last_joined_at: Date;
        host_user_id: string;
        topic_name: string | null;
      }>(
        `
      SELECT
        sr.id,
        sr.title,
        sr.slug,
        sr.description,
        sr.room_type,
        sr.status,
        rm.last_joined_at,
        sr.host_user_id,
        t.name AS topic_name
      FROM room_members rm
      JOIN study_rooms sr ON sr.id = rm.room_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      WHERE rm.user_id = $1 AND rm.member_status = 'active'
        AND sr.status = 'active'
      ORDER BY rm.last_joined_at DESC
      LIMIT 1
    `,
        [userId],
      );
    },
    trending() {
      return db.query<{
        id: string;
        name: string;
        category: string;
        slug: string;
        level_hint: string | null;
        room_count: string;
        learner_count: string;
      }>(`SELECT t.id, t.name, t.category, t.slug, t.level_hint,
              COUNT(DISTINCT rt.room_id) AS room_count,
              COUNT(DISTINCT rm.user_id) AS learner_count
       FROM topics t
       LEFT JOIN room_topics rt ON rt.topic_id = t.id
       LEFT JOIN study_rooms sr ON sr.id = rt.room_id
       LEFT JOIN room_members rm ON rm.room_id = rt.room_id
       WHERE t.is_active = true AND (rt.room_id IS NULL OR sr.visibility = 'public')
       GROUP BY t.id
       ORDER BY room_count DESC, learner_count DESC
       LIMIT 12`);
    },
    titles(ids: string[]) {
      return db.query<Id & { title: string }>('SELECT id,title FROM study_rooms WHERE id=ANY($1)', [
        ids,
      ]);
    },
    topics(ids: string[]) {
      return db.query<Id & { name: string; slug: string; category: string }>(
        'SELECT id,name,slug,category FROM topics WHERE id=ANY($1)',
        [ids],
      );
    },
  };
}
export function createRoomRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type RoomRepository = ReturnType<typeof createRoomRepository>;
