import type { AdminAction } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';

type Entry = Pick<AdminAction,'action'|'targetType'|'reason'> & {
  actor: string | null; targetId?: string; targetUser?: string; reportId?: string; expiresAt?: string | null;
};

export function logAction(tx: Database, entry: Entry) {
  return tx.query<{expires_at: Date | null}>(`INSERT INTO admin_actions(actor_user_id,action,target_type,target_id,target_user_id,report_id,reason,created_at,expires_at)
    SELECT $1,$2::varchar,$3,$4,$5,$6,$7,t,CASE WHEN $2='room.enter' THEN t+interval '2 hours' ELSE $8::timestamptz END
    FROM (SELECT clock_timestamp() AS t) stamp RETURNING expires_at`,
    [entry.actor,entry.action,entry.targetType,entry.targetId,entry.targetUser,entry.reportId,entry.reason,entry.expiresAt]);
}

export function endPasses(userId: string, tx: Database) {
  return tx.query(`UPDATE admin_actions SET expires_at=clock_timestamp()
    WHERE actor_user_id=$1 AND action='room.enter' AND expires_at>clock_timestamp()`,[userId]);
}

export async function exportData(userId: string, tx: Database) {
  const { rows } = await tx.query(`SELECT action,created_at AS "createdAt" FROM admin_actions
    WHERE actor_user_id=$1 ORDER BY created_at,id`,[userId]);
  const suspensions = await tx.query(`SELECT action,created_at AS "createdAt",expires_at AS "expiresAt"
    FROM admin_actions WHERE target_user_id=$1 AND action IN ('user.suspend','user.lift') ORDER BY created_at,id`,[userId]);
  return { actions: rows, suspensions: suspensions.rows };
}

// The exclusion list and log page must see the same reports, even during concurrent inserts.
export function readSnapshot(tx: Database) {
  return tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
}

export async function actions(tx: Database, excluded: string[], before?: string) {
  return (await tx.query<Omit<AdminAction,'actor'|'targetUser'> & {actor: string | null; targetUser: string | null}>(
    `SELECT id,actor_user_id AS actor,action,target_type AS "targetType",target_id AS "targetId",
      target_user_id AS "targetUser",report_id AS "reportId",reason,expires_at AS "expiresAt",created_at AS "createdAt"
      FROM admin_actions WHERE (report_id IS NULL OR report_id<>ALL($1::uuid[]))
        AND ($2::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM admin_actions
          WHERE id=$2 AND (report_id IS NULL OR report_id<>ALL($1::uuid[]))))
      ORDER BY created_at DESC,id DESC LIMIT 51`,[excluded,before])).rows;
}

export async function livePass(userId: string, roomId: string, tx: Database) {
  return !!(await tx.query(`SELECT 1 FROM admin_actions WHERE actor_user_id=$1 AND target_id=$2
    AND action='room.enter' AND target_type='room' AND expires_at>clock_timestamp() LIMIT 1`,[userId,roomId])).rowCount;
}
