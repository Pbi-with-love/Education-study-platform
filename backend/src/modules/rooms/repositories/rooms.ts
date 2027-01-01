import type { RoomsQuery, RoomState } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';
type Id = { id: string };
export type LiveRooms = Map<string, { sessionId: string; online: number; state: RoomState }>;
export interface RoomRow extends Id {
  title: string;
  slug: string;
  description: string | null;
  room_type: string;
  difficulty_level: string;
  visibility: string;
  preview_enabled?: boolean;
  preview_revision?: number;
  max_capacity: number;
  status: string;
  host_user_id: string;
  group_id?: string | null;
  host_name?: string | null;
  topic_name?: string | null;
  state?: RoomState;
  participant_count?: string | number;
  joined_at?: Date;
  last_joined_at?: Date;
  cover_image_url: string | null;
  active_session_id?: string | null;
  created_at: Date;
}

export function roomMethods(db: Database) {
  return {
    activeHosted(userId: string) {
      return db.query<Id>("SELECT id FROM study_rooms WHERE host_user_id=$1 AND status='active' ORDER BY id", [userId]);
    },
    lockRooms(ids: string[]) {
      return db.query('SELECT id FROM study_rooms WHERE id=ANY($1) ORDER BY id FOR NO KEY UPDATE', [ids]);
    },
    async passOn(roomId: string, userId: string) {
      await db.query('UPDATE study_rooms SET host_user_id=$2 WHERE id=$1', [roomId, userId]);
      await db.query("UPDATE room_members SET role='member' WHERE room_id=$1 AND role='host' AND user_id<>$2", [roomId, userId]);
      await db.query("UPDATE room_members SET role='host', member_status='active' WHERE room_id=$1 AND user_id=$2",
        [roomId, userId]);
    },
    // The group's active room, locked.
    lockGroupRoom(groupId: string) {
      return db.query<RoomRow>(
        "SELECT * FROM study_rooms WHERE group_id=$1 AND status='active' FOR NO KEY UPDATE", [groupId]);
    },
    groupRoom(groupId: string) {
      return db.query<RoomRow>("SELECT * FROM study_rooms WHERE group_id=$1 AND status='active'", [groupId]);
    },
    groupRoomIds(groupId: string) {
      return db.query<Id>('SELECT id FROM study_rooms WHERE group_id=$1', [groupId]);
    },
    groupOfRoom(roomId: string) {
      return db.query<{ group_id: string | null }>('SELECT group_id FROM study_rooms WHERE id=$1', [roomId]);
    },
    retitle(roomId: string, title: string) {
      return db.query('UPDATE study_rooms SET title=$2 WHERE id=$1 AND title<>$2', [roomId, title]);
    },
    ownRooms(userId: string) {
      return db.query(`SELECT id,title,description,slug,room_type AS "roomType",visibility,status,created_at AS "createdAt"
        FROM study_rooms WHERE host_user_id=$1 ORDER BY created_at,id`, [userId]);
    },
    publicRooms(userId: string, live: LiveRooms, { topic, level, state, q, page }: RoomsQuery, preferred: string[]) {
      // shortcut: sends all live rooms to the query, revisit at thousands of live rooms
      const values = [...live.values()];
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
      LEFT JOIN unnest($1::uuid[], $2::int[], $3::text[]) AS live(room_id, online, state) ON live.room_id=sr.id
      WHERE sr.visibility='public' AND sr.status='active'
        AND NOT EXISTS (SELECT 1 FROM room_members m
          WHERE m.room_id=sr.id AND m.user_id=$10 AND m.member_status='banned')
        AND ($4::text IS NULL OR t.slug=$4)
        AND ($5::text IS NULL OR sr.difficulty_level=$5)
        AND ($6::text IS NULL OR coalesce(live.state,'open')=$6)
        AND ($7::text IS NULL OR strpos(lower(sr.title),lower($7))>0
          OR strpos(lower(sr.description),lower($7))>0 OR strpos(lower(t.name),lower($7))>0)
      ORDER BY coalesce(rt.topic_id=ANY($9::uuid[]),false) DESC, coalesce(live.online,0) DESC, sr.created_at DESC, sr.id
      LIMIT 13 OFFSET $8
    `,
        [[...live.keys()], values.map(v => v.online), values.map(v => v.state), topic, level, state, q, (page-1)*12, preferred, userId],
      );
    },
    allRooms({q,status,page}: import('@nexus/contracts').AdminRoomsQuery) {
      return db.query<RoomRow>(`SELECT sr.*,t.name AS topic_name FROM study_rooms sr
        LEFT JOIN room_topics rt ON rt.room_id=sr.id AND rt.is_primary
        LEFT JOIN topics t ON t.id=rt.topic_id
        WHERE sr.status=$1 AND ($2::text IS NULL OR strpos(lower(sr.title),lower($2))>0)
        ORDER BY sr.created_at DESC,sr.id DESC LIMIT 21 OFFSET $3`,
        [status === 'closed' ? 'archived' : 'active',q,(page-1)*20]);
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
      groupId: string | null = null,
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
          status,
          group_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9)
        RETURNING *
      `,
        [userId, title, slug, description, roomType, difficulty, visibility, maxCapacity, groupId],
      );
    },
    lockForEntry(roomId: string) {
      return db.query<RoomRow>(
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
    places(userId: string, roomIds: string[]) {
      return db.query<{ id: string; slug: string; title: string; groupId: string | null; isHost: boolean;
        status: string | null }>(
        `SELECT sr.id,sr.slug,sr.title,sr.group_id AS "groupId",sr.host_user_id=$1 AS "isHost",
           rm.member_status AS status FROM study_rooms sr
         LEFT JOIN room_members rm ON rm.room_id=sr.id AND rm.user_id=$1
         WHERE sr.id=ANY($2)`, [userId, roomIds]);
    },
    publicRoomIds() {
      return db.query<Id>(
        "SELECT id FROM study_rooms WHERE visibility='public' AND status IN ('active', 'archived')",
      );
    },
    preview(key: string) {
      const byId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key);
      return db.query<RoomRow>(
        `SELECT sr.*,t.name AS topic_name FROM study_rooms sr
         LEFT JOIN room_topics rt ON rt.room_id=sr.id AND rt.is_primary
         LEFT JOIN topics t ON t.id=rt.topic_id
         WHERE sr.id=$1 OR sr.slug=$2`, byId ? [key, null] : [null, key],
      );
    },
    setPreview(roomId: string, enabled: boolean) {
      return db.query<RoomRow>(
        'UPDATE study_rooms SET preview_enabled=$2 WHERE id=$1 RETURNING *', [roomId, enabled]);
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
      return db.query<RoomRow>(
        `
      SELECT
        sr.*,
        rm.last_joined_at,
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
    titles(ids: string[]) {
      return db.query<Id & { title: string }>('SELECT id,title FROM study_rooms WHERE id=ANY($1)', [
        ids,
      ]);
    },
  };
}
