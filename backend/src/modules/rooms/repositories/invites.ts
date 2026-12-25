import type { Database } from '../../../platform/db.ts';
type Invite = { id: string; code: string; expiresAt: Date };
type Id = { id: string };

export function inviteMethods(db: Database) {
  return {
    insertInvite(roomId: string, userId: string, code: string) {
      return db.query<Invite>(
        `INSERT INTO room_invites (room_id, created_by, code, expires_at)
         VALUES ($1, $2, $3, statement_timestamp() + interval '168 hours')
         ON CONFLICT (code) DO NOTHING RETURNING id, code, expires_at AS "expiresAt"`,
        [roomId, userId, code],
      );
    },
    inviteRoom(inviteId: string) {
      return db.query<{ room_id: string }>('SELECT room_id FROM room_invites WHERE id=$1', [inviteId]);
    },
    revokeInvite(inviteId: string) {
      return db.query(
        'UPDATE room_invites SET revoked_at=clock_timestamp() WHERE id=$1 AND revoked_at IS NULL',
        [inviteId],
      );
    },
    validInvite(roomId: string, code: string) {
      return db.query<Id>(
        `SELECT id FROM room_invites WHERE room_id=$1 AND code=$2
         AND revoked_at IS NULL AND expires_at > clock_timestamp()`,
        [roomId, code],
      );
    },
    liveInvites(roomId: string) {
      return db.query<Invite>(
        `SELECT id, code, expires_at AS "expiresAt" FROM room_invites
         WHERE room_id=$1 AND revoked_at IS NULL AND expires_at > clock_timestamp()
         ORDER BY created_at DESC`,
        [roomId],
      );
    },
  };
}
