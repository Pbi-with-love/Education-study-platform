import type { Database } from '../../../platform/db.ts';
import type { Table } from '../policies/halls.ts';
import type { RoomRow } from './rooms.ts';

type Slot = { hall: string; mapVersion: number; anchor: string };
// The configured tables as rows, numbered in their order.
const columns = (slots: Slot[]) => [slots.map(s => s.hall), slots.map(s => s.mapVersion), slots.map(s => s.anchor)];
const notBanned = `NOT EXISTS (SELECT 1 FROM room_members m
  WHERE m.room_id=r.id AND m.user_id=$1 AND m.member_status='banned')`;

const eligible = "r.visibility='public' AND r.status='active' AND r.group_id IS NULL";

export function hallMethods(db: Database) {
  return {
    /** Of these, the public rooms this viewer may discover. */
    async openToViewer(viewerId: string, roomIds: string[], configured: Slot[]) {
      return (await db.query<{ id: string; title: string; preview: boolean; anchor: string | null }>(`
        SELECT r.id,r.title,r.preview_enabled AS preview,at.anchor
        FROM study_rooms r
        LEFT JOIN (
          SELECT p.room_id,p.anchor FROM hall_table_placements p
          JOIN unnest($3::text[],$4::int[],$5::text[]) AS s(hall,map_version,anchor)
            USING (hall,map_version,anchor)
        ) at ON at.room_id=r.id
        WHERE r.id=ANY($2) AND ${eligible} AND ${notBanned}
        ORDER BY array_position($2::uuid[],r.id)`, [viewerId, roomIds, ...columns(configured)])).rows;
    },
    async placedRooms(viewerId: string, configured: Slot[]) {
      return (await db.query<RoomRow>(`
        SELECT r.id,r.title,r.slug,r.description,r.room_type,r.difficulty_level,r.visibility,r.max_capacity,
          r.status,r.host_user_id,r.cover_image_url,r.created_at,t.name AS topic_name
        FROM hall_table_placements p
        JOIN unnest($2::text[],$3::int[],$4::text[]) WITH ORDINALITY AS s(hall,map_version,anchor,position)
          ON s.hall=p.hall AND s.map_version=p.map_version AND s.anchor=p.anchor
        JOIN study_rooms r ON r.id=p.room_id
        LEFT JOIN room_topics rt ON rt.room_id=r.id AND rt.is_primary
        LEFT JOIN topics t ON t.id=rt.topic_id
        WHERE ${eligible} AND ${notBanned}
        ORDER BY s.position`, [viewerId, ...columns(configured)])).rows;
    },
    lockPlacement() {
      return db.query('SELECT pg_advisory_xact_lock(9133,1)');
    },
    async eligibleRooms() {
      return (await db.query<{ id: string; created_at: Date }>(
        `SELECT id,created_at FROM study_rooms r WHERE ${eligible}`)).rows;
    },
    async hallTables() {
      return (await db.query<Table>(
        'SELECT room_id AS "roomId",hall,map_version AS "mapVersion",anchor FROM hall_table_placements')).rows;
    },
    removeTables(roomIds: string[]) {
      return db.query('DELETE FROM hall_table_placements WHERE room_id=ANY($1)', [roomIds]);
    },
    addTables(tables: Table[]) {
      return db.query(`INSERT INTO hall_table_placements (room_id,hall,map_version,anchor)
        SELECT "roomId",hall,"mapVersion",anchor FROM jsonb_to_recordset($1)
          AS t("roomId" uuid,hall text,"mapVersion" int,anchor text)`, [JSON.stringify(tables)]);
    },
  };
}
