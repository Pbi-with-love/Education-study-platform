import type { AdminAction } from '@nexus/contracts';
import type { Database } from '../../platform/db.ts';

type Entry = Pick<AdminAction,'action'|'targetType'|'reason'> & {
  actor: string | null; targetId?: string; targetUser?: string; reportId?: string;
};

export function logAction(tx: Database, entry: Entry) {
  return tx.query(`INSERT INTO admin_actions(actor_user_id,action,target_type,target_id,target_user_id,report_id,reason)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [entry.actor,entry.action,entry.targetType,entry.targetId,entry.targetUser,entry.reportId,entry.reason]);
}

export async function exportData(userId: string, tx: Database) {
  const { rows } = await tx.query(`SELECT action,created_at AS "createdAt" FROM admin_actions
    WHERE actor_user_id=$1 ORDER BY created_at,id`,[userId]);
  return { actions: rows };
}

// The exclusion list and log page must see the same reports, even during concurrent inserts.
export function readSnapshot(tx: Database) {
  return tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
}

export async function actions(tx: Database, excluded: string[], before?: string) {
  return (await tx.query<Omit<AdminAction,'actor'|'targetUser'> & {actor: string | null; targetUser: string | null}>(
    `SELECT id,actor_user_id AS actor,action,target_type AS "targetType",target_id AS "targetId",
      target_user_id AS "targetUser",report_id AS "reportId",reason,created_at AS "createdAt"
      FROM admin_actions WHERE (report_id IS NULL OR report_id<>ALL($1::uuid[]))
        AND ($2::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM admin_actions
          WHERE id=$2 AND (report_id IS NULL OR report_id<>ALL($1::uuid[]))))
      ORDER BY created_at DESC,id DESC LIMIT 51`,[excluded,before])).rows;
}
