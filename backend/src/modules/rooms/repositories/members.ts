import type { Database } from '../../../platform/db.ts';

export function memberMethods(db: Database) {
  return {
    // The moderator who has been a member longest.
    successor(roomId: string, userId: string) {
      return db.query<{ user_id: string }>(
        `SELECT user_id FROM room_members WHERE room_id=$1 AND user_id<>$2 AND role='moderator' AND member_status='active'
         ORDER BY joined_at,user_id LIMIT 1`, [roomId, userId]);
    },
    leaveMember(roomId: string, userId: string) {
      return db.query(
        "UPDATE room_members SET role='member', member_status='left' WHERE room_id=$1 AND user_id=$2 AND member_status='active'",
        [roomId, userId]);
    },
    ownMemberships(userId: string) {
      return db.query(`SELECT room_id AS "roomId",role,member_status AS status,joined_at AS "joinedAt",
        last_joined_at AS "lastJoinedAt" FROM room_members WHERE user_id=$1 ORDER BY joined_at,room_id`, [userId]);
    },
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
      VALUES ($1, $2, $3, 'active', clock_timestamp(), clock_timestamp())
      ON CONFLICT (room_id, user_id) DO UPDATE
      SET member_status = 'active', last_joined_at = EXCLUDED.last_joined_at
    `,
        [roomId, userId, role],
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
      SET last_joined_at = clock_timestamp()
      WHERE room_id = $1
        AND user_id = $2
    `,
        [roomId, userId],
      );
    },
    socketAccess(roomId: string, userId: string) {
      return db.query<{ status: string; member_status: string | null }>(
        `SELECT r.status, m.member_status FROM study_rooms r
         LEFT JOIN room_members m ON m.room_id=r.id AND m.user_id=$2 WHERE r.id=$1`,
        [roomId, userId],
      );
    },
    managedMembers(roomId: string) {
      return db.query<{ user_id: string; member_status: string }>(
        `SELECT user_id, member_status FROM room_members WHERE room_id=$1 AND
         (member_status='banned' OR (member_status='active' AND role='moderator'))`,
        [roomId],
      );
    },
    updateMember(roomId: string, userId: string, role: string, status: string) {
      return db.query(
        'UPDATE room_members SET role=$3, member_status=$4 WHERE room_id=$1 AND user_id=$2',
        [roomId, userId, role, status],
      );
    },
    roles(ids: string[]) {
      return db.query<{ room_id: string; user_id: string; role: 'host' | 'moderator' | 'member' }>(
        "SELECT room_id,user_id,role FROM room_members WHERE room_id=ANY($1) AND member_status='active'",
        [ids],
      );
    },
    mentionCandidates(roomId: string, ids: string[]) {
      return db.query<{user_id:string; member_status:string}>(
        'SELECT user_id,member_status FROM room_members WHERE room_id=$1 AND user_id=ANY($2)',[roomId,ids]);
    },
    membership(roomId: string, userId: string) {
      return db.query<{ member_status: string; role: string }>(
        'SELECT member_status, role FROM room_members WHERE room_id = $1 AND user_id = $2',
        [roomId, userId],
      );
    },
  };
}
