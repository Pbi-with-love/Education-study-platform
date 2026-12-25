import type { ReportPayload } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';
type Id = { id: string };

export function reportMethods(db: Database) {
  return {
    deleteReportsAbout(userId: string) {
      return db.query("DELETE FROM reports WHERE target_type='user' AND (target_id=$1 OR reported_user_id=$1)", [userId]);
    },
    // Only what the caller sent: a report about them would expose its sender.
    ownReports(userId: string) {
      return db.query(`SELECT target_type AS "targetType",reason,created_at AS "createdAt"
        FROM reports WHERE reporter_user_id=$1 ORDER BY created_at,id`, [userId]);
    },
    insertBoardReport(userId: string, counted: boolean, type: import('@nexus/contracts').BoardTarget | 'post', id: string,
      reason: string, target: { authorUserId: string | null; text: string; isAnonymous: boolean }) {
      return db.query(`INSERT INTO reports(reporter_user_id,reported_user_id,target_type,target_id,reason,content,is_anonymous,is_counted,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp()) ON CONFLICT DO NOTHING`,
        [userId,target.authorUserId,type,id,reason,target.text,target.isAnonymous,counted]);
    },
    insertReport(userId: string, input: ReportPayload, reported: string | null, content: string | null, anonymous: boolean) {
      return db.query(`INSERT INTO reports(room_id,group_id,reporter_user_id,reported_user_id,target_type,target_id,reason,content,is_anonymous)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [input.roomId,input.groupId,userId,reported,input.targetType,input.targetId,input.reason,content,anonymous]);
    },
    reports(place: {roomId:string}|{groupId:string}, userId: string) {
      const room = 'roomId' in place;
      return db.query<Omit<ReportPayload, 'roomId'|'groupId'> & {
        id: string; createdAt: Date; content: string | null; isAnonymous: boolean; subject: string | null;
      }>(`SELECT id,target_type AS "targetType",target_id AS "targetId",reason,content,is_anonymous AS "isAnonymous",
          CASE WHEN NOT is_anonymous THEN reported_user_id END AS subject,created_at AS "createdAt"
        FROM reports WHERE ${room ? 'room_id' : 'group_id'}=$1 AND reported_user_id IS DISTINCT FROM $2
        ORDER BY created_at DESC,id DESC LIMIT 100`, [room ? place.roomId : place.groupId,userId]);
    },
    async reportConnections(userId: string, only?: string[] | null) {
      const {rows} = await db.query<Id>(`
        SELECT reported_user_id AS id FROM reports WHERE reporter_user_id=$1
          AND reported_user_id IS NOT NULL AND NOT is_anonymous
          AND ($2::uuid[] IS NULL OR reported_user_id=ANY($2))
        UNION SELECT reporter_user_id FROM reports WHERE reported_user_id=$1
          AND reporter_user_id IS NOT NULL AND NOT is_anonymous
          AND ($2 IS NULL OR reporter_user_id=ANY($2))`, [userId,only]);
      return rows.map(row => row.id);
    },
    async reportCounts(ids: string[]) {
      const { rows } = await db.query<{ id: string; n: number }>(`SELECT target_id AS id,count(*)::int AS n FROM reports
        WHERE is_counted AND status<>'dismissed' AND target_id=ANY($1) GROUP BY target_id`, [ids]);
      return new Map(rows.map(row => [row.id, row.n]));
    },
  };
}

type AdminRow = Omit<import('@nexus/contracts').AdminReport,
  'group'|'contentState'|'reportedUser'|'handledBy'|'handledAt'|'createdAt'> & {
  groupId: string | null; subject: string | null; handler: string | null; handledAt: Date | null; createdAt: Date;
};

export async function reportsAbout(userId: string, tx: Database) {
  return (await tx.query<Id>('SELECT id FROM reports WHERE reported_user_id=$1',[userId])).rows.map(r=>r.id);
}

export async function adminReports(userId: string, query: import('@nexus/contracts').AdminReportsQuery | Id, tx: Database) {
  const before = 'before' in query ? query.before : undefined;
  if (before && !(await tx.query('SELECT 1 FROM reports WHERE id=$1 AND reported_user_id IS DISTINCT FROM $2',
    [before,userId])).rowCount) return;
  return (await tx.query<AdminRow>(`SELECT r.id,r.status,r.target_type AS "targetType",r.target_id AS "targetId",
    r.reason,r.content,r.is_anonymous AS "isAnonymous",CASE WHEN NOT r.is_anonymous THEN r.reported_user_id END AS subject,
    r.group_id AS "groupId",CASE WHEN s.id IS NOT NULL THEN json_build_object('id',s.id,'slug',s.slug,'title',s.title,'visibility',s.visibility,'status',s.status) END AS room,
    r.created_at AS "createdAt",r.handled_by AS handler,r.handled_at AS "handledAt",r.note
    FROM reports r LEFT JOIN study_rooms s ON s.id=r.room_id
    WHERE r.reported_user_id IS DISTINCT FROM $1 AND (r.id=$2 OR r.status=$3)
      AND ($4::uuid IS NULL OR (r.created_at,r.id)<(SELECT created_at,id FROM reports WHERE id=$4))
    ORDER BY r.created_at DESC,r.id DESC LIMIT 21`,
  [userId,'id' in query ? query.id : null,'status' in query ? query.status : null,before])).rows;
}

export async function reportForUpdate(userId: string, id: string, tx: Database) {
  await tx.query('SELECT id FROM reports WHERE id=$1 FOR UPDATE',[id]);
  return (await tx.query<Pick<AdminRow,'targetId'|'targetType'|'status'|'isAnonymous'> & { roomId: string | null; groupId: string | null; isSelf: boolean }>(
    `SELECT target_type AS "targetType",target_id AS "targetId",status,room_id AS "roomId",group_id AS "groupId",is_anonymous AS "isAnonymous",
      reported_user_id IS NOT DISTINCT FROM $2 AS "isSelf" FROM reports WHERE id=$1`, [id,userId])).rows[0];
}

export function handleReport(userId: string, id: string, input: import('@nexus/contracts').AdminHandle, tx: Database) {
  return tx.query('UPDATE reports SET status=$2,note=$3,handled_by=$4,handled_at=clock_timestamp() WHERE id=$1',
    [id,input.status,input.note,userId]);
}
