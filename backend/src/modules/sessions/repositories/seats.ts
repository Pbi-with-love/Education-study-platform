import { seatIdSchema, type RoomEntry } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';

export type Hold = {
  id: string;
  user_id: string;
  room_id: string;
  session_id: string;
  seat_number: number;
  confirmed: boolean;
  legacy_owner: boolean;
  seat_revision: string;
};
type Attempt = {
  room_id: string | null;
  hold_id: string | null;
  action: 'create' | 'join' | 'socket' | null;
  input: string | null;
  cancelled: boolean;
};

const live = "p.left_at IS NULL AND p.last_seen_at > clock_timestamp()-interval '30 seconds'";
const columns = 'p.id,p.user_id,p.room_id,p.session_id,p.seat_number,p.last_seen_at>p.joined_at AS confirmed,p.legacy_owner,coalesce(r.revision,0) AS seat_revision';

export function seatMethods(db: Database) {
  return {
    lockAdmission(userId: string) {
      return db.query('SELECT pg_advisory_xact_lock(9134,hashtext($1))', [userId]);
    },
    async priorRoom(userId: string) {
      return (await db.query<{ room_id: string }>(
        'SELECT room_id FROM session_participants WHERE user_id=$1 AND left_at IS NULL', [userId])).rows[0]?.room_id;
    },
    async hold(userId: string) {
      return (await db.query<Hold>(`SELECT ${columns} FROM session_participants p LEFT JOIN room_seat_revisions r USING (room_id) WHERE p.user_id=$1 AND ${live}`, [userId])).rows[0];
    },
    async roomHolds(roomId: string) {
      return (await db.query<Hold>(`SELECT ${columns} FROM session_participants p LEFT JOIN room_seat_revisions r USING (room_id) WHERE p.room_id=$1 AND ${live}
        ORDER BY p.seat_number`, [roomId])).rows;
    },
    async confirmedHolds(roomIds: string[]) {
      return (await db.query<{ id: string; user_id: string; room_id: string; seat_number: number }>(`
        SELECT p.id,p.user_id,p.room_id,p.seat_number FROM session_participants p
        JOIN room_sessions s ON s.id=p.session_id AND s.ended_at IS NULL
        WHERE p.room_id=ANY($1) AND ${live} AND p.last_seen_at>p.joined_at
        ORDER BY p.room_id,p.seat_number`, [roomIds])).rows;
    },
    async confirmedRooms(userIds: string[]) {
      return (await db.query<{ room_id: string }>(`SELECT DISTINCT p.room_id FROM session_participants p
        WHERE p.user_id=ANY($1) AND ${live} AND p.last_seen_at>p.joined_at`, [userIds])).rows.map(row => row.room_id);
    },
    async studyTimes(roomIds: string[]) {
      // Search sessions newest first. Even legacy stays without room_id have a session.
      const lastConfirmed = `SELECT max(coalesce(p.left_at,p.last_seen_at)) AS last_stay
        FROM session_participants p WHERE p.session_id=s.id AND p.last_seen_at>p.joined_at`;
      return (await db.query<{ room_id: string; last_stay: Date | null; live: boolean; held: boolean }>(`
        SELECT room.id AS room_id, greatest(recent.last_stay, overlapping.last_stay) AS last_stay,
          holds.live, holds.held
        FROM unnest($1::uuid[]) room(id)
        LEFT JOIN LATERAL (
          SELECT s.id,s.started_at,stay.last_stay
          FROM room_sessions s CROSS JOIN LATERAL (${lastConfirmed}) stay
          WHERE s.room_id=room.id AND stay.last_stay IS NOT NULL
          ORDER BY s.started_at DESC LIMIT 1
        ) recent ON true
        LEFT JOIN LATERAL (
          SELECT max(stay.last_stay) AS last_stay
          FROM room_sessions s CROSS JOIN LATERAL (${lastConfirmed}) stay
          WHERE s.room_id=room.id AND s.id<>recent.id AND s.started_at<=recent.started_at
            AND (s.ended_at IS NULL OR s.ended_at>recent.last_stay)
        ) overlapping ON true
        CROSS JOIN LATERAL (
          SELECT coalesce(bool_or(p.last_seen_at>p.joined_at),false) AS live, count(*)>0 AS held
          FROM session_participants p WHERE p.room_id=room.id AND ${live}
        ) holds`, [roomIds])).rows;
    },
    async seatRevision(roomId: string) {
      return Number((await db.query<{ revision: string }>(
        'SELECT revision FROM room_seat_revisions WHERE room_id=$1', [roomId])).rows[0]?.revision ?? 0);
    },
    async bumpSeating(roomId: string) {
      return Number((await db.query<{ revision: string }>(`INSERT INTO room_seat_revisions (room_id,revision)
        VALUES ($1,1) ON CONFLICT (room_id) DO UPDATE SET revision=room_seat_revisions.revision+1
        RETURNING revision`, [roomId])).rows[0].revision);
    },
    closeEndedStays(roomId: string) {
      return db.query(`UPDATE session_participants p SET left_at=greatest(p.joined_at,least(p.last_seen_at,s.ended_at))
        FROM room_sessions s WHERE s.id=p.session_id AND p.room_id=$1 AND p.left_at IS NULL AND s.ended_at IS NOT NULL`,
      [roomId]);
    },
    async availableChair(roomId: string, capacity: number) {
      return (await db.query<{ chair: number }>(`SELECT chair FROM generate_series(1,least($2::int,20)) chair
        WHERE NOT EXISTS (SELECT 1 FROM session_participants
          WHERE room_id=$1 AND seat_number=chair AND left_at IS NULL)
        ORDER BY chair LIMIT 1`, [roomId, capacity])).rows[0]?.chair;
    },
    async attempt(userId: string, requestId: string) {
      return (await db.query<Attempt>(`SELECT room_id,hold_id,action,input,cancelled FROM room_entry_attempts
        WHERE user_id=$1 AND request_id=$2`, [userId, requestId])).rows[0];
    },
    markLegacyOwner(holdId: string) {
      return db.query('UPDATE session_participants SET legacy_owner=true WHERE id=$1', [holdId]);
    },
    bindAttempt(userId: string, requestId: string, hold: Hold, action: Attempt['action'], input: string | null) {
      return db.query(`INSERT INTO room_entry_attempts (user_id,request_id,room_id,hold_id,action,input)
        VALUES ($1,$2,$3,$4,$5,$6)`, [userId, requestId, hold.room_id, hold.id, action, input]);
    },
    cancelAttempt(userId: string, requestId: string) {
      return db.query(`INSERT INTO room_entry_attempts (user_id,request_id,cancelled) VALUES ($1,$2,true)
        ON CONFLICT (user_id,request_id) DO UPDATE SET cancelled=true`, [userId, requestId]);
    },
    async hasAttempts(holdId: string) {
      return Boolean((await db.query('SELECT 1 FROM room_entry_attempts WHERE hold_id=$1 AND NOT cancelled LIMIT 1',
        [holdId])).rowCount);
    },
  };
}

export const seatId = (chair: number) => seatIdSchema.parse('s' + String(chair).padStart(2, '0'));

export function asEntry(hold: Hold): RoomEntry {
  return {
    state: hold.confirmed ? 'seated' as const : 'pending' as const,
    roomId: hold.room_id,
    sessionId: hold.session_id,
    seatId: seatId(hold.seat_number),
    seatRevision: Number(hold.seat_revision),
  };
}
