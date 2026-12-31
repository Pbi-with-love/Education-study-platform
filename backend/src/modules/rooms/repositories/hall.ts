import type { Database } from '../../../platform/db.ts';
import type { Table } from '../policies/halls.ts';

const eligible = "r.visibility='public' AND r.status='active' AND r.group_id IS NULL";

export function hallMethods(db: Database) {
  return {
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
