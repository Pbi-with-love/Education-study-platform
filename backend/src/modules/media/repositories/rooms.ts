import { transactional, type Database, type Pool } from '../../../platform/db.ts';
import type { MediaKind } from '../policies/access.ts';

function methods(db: Database) {
  return {
    async reserve(roomId: string, sessionId: string, kind: MediaKind, name: string) {
      await db.query('INSERT INTO media_provider_rooms (name,room_id,session_id,kind) VALUES ($1,$2,$3,$4)',
        [name, roomId, sessionId, kind]);
    },
    async reserveParticipants(endpoints: readonly { identity: string; room: string }[]) {
      await db.query(`INSERT INTO media_provider_participants (identity,room_name)
        SELECT * FROM unnest($1::uuid[], $2::uuid[])`,
      [endpoints.map(endpoint => endpoint.identity), endpoints.map(endpoint => endpoint.room)]);
    },
    async advance(sessionId: string) {
      const { rows } = await db.query<{ epoch: number }>(`
        INSERT INTO media_epochs VALUES ($1,1)
        ON CONFLICT (session_id) DO UPDATE SET epoch=media_epochs.epoch+1 RETURNING epoch`, [sessionId]);
      return rows[0].epoch;
    },
    async pending(roomId: string, kind?: MediaKind) {
      return !!(await db.query(`SELECT 1 FROM media_provider_rooms
        WHERE room_id=$1 AND ($2::text IS NULL OR kind=$2) AND retiring LIMIT 1`, [roomId, kind ?? null])).rowCount;
    },
    async retiringRooms(roomId: string) {
      const { rows } = await db.query<{ name: string; kind: MediaKind; preview_revocation: boolean }>(
        'SELECT name,kind,preview_revocation FROM media_provider_rooms WHERE room_id=$1 AND retiring', [roomId]);
      return rows;
    },
    async pendingParticipants(ids: string[]) {
      return !!(await db.query('SELECT 1 FROM media_provider_participants WHERE identity=ANY($1) AND retiring LIMIT 1', [ids])).rowCount;
    },
    async pendingPreview(roomId: string) {
      return !!(await db.query('SELECT 1 FROM media_provider_rooms WHERE room_id=$1 AND preview_revocation LIMIT 1', [roomId])).rowCount;
    },
    async names() {
      const { rows } = await db.query<{ name: string; room_id: string; preview_revocation: boolean }>(
        'SELECT name,room_id,preview_revocation FROM media_provider_rooms');
      return rows;
    },
    async mark(roomId: string, kinds: readonly MediaKind[], preview = false) {
      await db.query(`UPDATE media_provider_rooms SET retiring=true, preview_revocation=preview_revocation OR $3
        WHERE room_id=$1 AND kind=ANY($2)`, [roomId, kinds, preview]);
    },
    async markParticipants(ids: string[]) {
      await db.query('UPDATE media_provider_participants SET retiring=true WHERE identity=ANY($1)', [ids]);
    },
    async forgetParticipants(ids: string[]) {
      await db.query('DELETE FROM media_provider_participants WHERE identity=ANY($1)', [ids]);
    },
    async forget(names: string[]) {
      await db.query('DELETE FROM media_provider_rooms WHERE name=ANY($1)', [names]);
    },
  };
}

export const createMediaRepository = (pool: Pool) => transactional(pool, methods);
