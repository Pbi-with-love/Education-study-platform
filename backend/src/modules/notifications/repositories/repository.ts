import type { NotificationType } from '@nexus/contracts';
import { transactional, type Database, type Pool } from '../../../platform/db.ts';

export type Row = {
  id: string; type: NotificationType; actorId: string | null; roomId: string | null; groupId: string | null;
  messageId: string | null; questionId: string | null; noteId: string | null; boardQuestionId: string | null; createdAt: Date; isRead: boolean;
};
export type NewRow = Partial<Pick<Row, 'actorId' | 'roomId' | 'groupId' | 'messageId' | 'questionId' | 'noteId' | 'boardQuestionId'>> &
  { type: NotificationType; sourceKey: string };

const columns = `id,type,actor_user_id AS "actorId",room_id AS "roomId",group_id AS "groupId",
  message_id AS "messageId",question_id AS "questionId",note_id AS "noteId",board_question_id AS "boardQuestionId",created_at AS "createdAt",read_at IS NOT NULL AS "isRead"`;

function methods(db: Database) {
  return {
    // Handlers that judge what a person already has go one at a time. `userIds` must be sorted.
    lockUsers(userIds: string[]) {
      return db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('notification:'||id, 0)) FROM unnest($1::text[]) id", [userIds]);
    },
    async insert(userIds: string[], n: NewRow, quietMinutes: number | null) {
      return (await db.query<Row & { userId: string }>(
        `INSERT INTO notifications(user_id,type,actor_user_id,room_id,group_id,message_id,question_id,source_key,note_id,board_question_id)
         SELECT r.id,$2::varchar,$3,$4,$5::uuid,$6,$7,$8,$10,$11 FROM unnest($1::uuid[]) r(id)
         WHERE $9::int IS NULL OR NOT EXISTS (SELECT 1 FROM notifications o WHERE o.user_id=r.id AND o.type=$2::varchar
           AND o.group_id=$5::uuid AND o.created_at>clock_timestamp()-make_interval(mins => $9))
         ON CONFLICT (user_id,source_key) DO NOTHING
         RETURNING user_id AS "userId",${columns}`,
        [userIds, n.type, n.actorId ?? null, n.roomId ?? null, n.groupId ?? null, n.messageId ?? null,
          n.questionId ?? null, n.sourceKey, quietMinutes, n.noteId ?? null, n.boardQuestionId ?? null])).rows;
    },
    async committed(ids: string[]) {
      const { rows } = await db.query<{ id: string }>('SELECT id FROM notifications WHERE id=ANY($1)',[ids]);
      return new Set(rows.map(row=>row.id));
    },
    async unread(userIds: string[]) {
      const { rows } = await db.query<{ userId: string; unread: number }>(
        `SELECT user_id AS "userId",count(*)::int AS unread FROM notifications
         WHERE user_id=ANY($1) AND read_at IS NULL GROUP BY user_id`, [userIds]);
      return new Map(rows.map(row => [row.userId, row.unread]));
    },
    owns(userId: string, id: string) {
      return db.query('SELECT 1 FROM notifications WHERE user_id=$1 AND id=$2', [userId, id]);
    },
    // The place in the order is read by the database, which keeps the microseconds.
    async page(userId: string, limit: number, before?: string) {
      return (await db.query<Row>(
        `SELECT ${columns} FROM notifications WHERE user_id=$1
         AND ($3::uuid IS NULL OR (created_at,id) < (SELECT created_at,id FROM notifications WHERE id=$3))
         ORDER BY created_at DESC,id DESC LIMIT $2`, [userId, limit, before ?? null])).rows;
    },
    // shortcut: rows are kept forever, delete read ones after some months when the table gets big.
    markRead(userId: string, ids: string[] | null) {
      return db.query(
        `UPDATE notifications SET read_at=clock_timestamp()
         WHERE user_id=$1 AND read_at IS NULL AND ($2::uuid[] IS NULL OR id=ANY($2))`, [userId, ids]);
    },
    async ownData(userId: string) {
      return (await db.query(
        `SELECT type,created_at AS "createdAt",read_at AS "readAt" FROM notifications
         WHERE user_id=$1 ORDER BY created_at,id`, [userId])).rows;
    },
  };
}
export function createNotificationRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type NotificationRepository = ReturnType<typeof createNotificationRepository>;
