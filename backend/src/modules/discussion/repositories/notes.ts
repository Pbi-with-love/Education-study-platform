import type { NoteStatus } from '@nexus/contracts';
import { type Database } from '../../../platform/db.ts';
type Id = { id: string };

export type NoteRow = {
  id: string; ownerId: string; messageId: string; isShared: boolean; status: NoteStatus; createdAt: Date;
  body: string; saidAt: Date; senderId: string | null; roomId: string | null; groupId: string | null;
  question: string | null; postId: string | null; postTitle: string | null; postVersion: number | null; postHidden: boolean;
};
// The one place that says whether a note is visible. Every list and command of notes starts from it.
// Only the text of the question is read, never who asked it.
export const liveNotes = `SELECT n.id,n.owner_user_id AS "ownerId",n.message_id AS "messageId",n.is_shared AS "isShared",
    n.public_status AS status,n.created_at AS "createdAt",m.body,m.created_at AS "saidAt",m.sender_user_id AS "senderId",
    m.room_id AS "roomId",m.group_id AS "groupId",q.body AS question,n.post_id AS "postId",p.title AS "postTitle",
    p.version AS "postVersion",p.hidden_at IS NOT NULL AS "postHidden"
  FROM notes n JOIN room_messages m ON m.id=n.message_id AND m.deleted_at IS NULL
  LEFT JOIN questions q ON q.id=m.question_id AND q.deleted_at IS NULL
  LEFT JOIN posts p ON p.id=n.post_id`;
// Public: the contributor agrees and still has an account.
export const isPublic = `n.public_status='agreed' AND m.sender_user_id IS NOT NULL`;

export function noteMethods(db: Database) {
  const rows = async (tail: string, values: unknown[]) => (await db.query<NoteRow>(`${liveNotes} ${tail}`, values)).rows;
  return {
    /** A live text message; anything else cannot be pinned. */
    async pinnable(messageId: string) {
      return (await db.query<{ roomId: string | null; groupId: string | null }>(
        `SELECT room_id AS "roomId",group_id AS "groupId" FROM room_messages
         WHERE id=$1 AND deleted_at IS NULL AND message_type='text'`, [messageId])).rows[0];
    },
    // Holds the message while the note is written; no row when it went away or the note exists.
    async insertNote(userId: string, messageId: string, shared: boolean) {
      return (await db.query<{ id: string }>(
        `INSERT INTO notes(owner_user_id,message_id,is_shared) SELECT $1,id,$3 FROM room_messages
         WHERE id=$2 AND deleted_at IS NULL FOR KEY SHARE ON CONFLICT DO NOTHING RETURNING id`,
        [userId, messageId, shared])).rows[0]?.id;
    },
    async noteOf(userId: string, messageId: string) {
      return (await rows('WHERE n.owner_user_id=$1 AND n.message_id=$2', [userId, messageId]))[0];
    },
    async note(id: string) {
      return (await rows('WHERE n.id=$1', [id]))[0];
    },
    async publicContributors(ids: string[]) {
      return (await db.query<Id>(`SELECT DISTINCT "senderId" AS id FROM (
        ${liveNotes} WHERE ${isPublic} AND n.post_id IS NULL AND n.owner_user_id=ANY($1)
      ) visible`, [ids])).rows.map(row => row.id);
    },
    async publicNotesBy(people: {userId: string; since: string}[], before: {at: string; id: string} | null,
      limit: number, suspended: string[]) {
      return (await db.query<NoteRow & {feedId: string; at: string}>(`
        SELECT x.* FROM jsonb_to_recordset($1) who("userId" uuid,since timestamptz)
        CROSS JOIN LATERAL (
          SELECT visible.*,key."feedId",to_char(t.public_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at
          FROM (
            ${liveNotes} WHERE ${isPublic} AND n.post_id IS NULL AND n.owner_user_id=who."userId" AND n.public_at>=who.since
              AND NOT m.sender_user_id=ANY($5)
          ) visible JOIN notes t ON t.id=visible.id
          CROSS JOIN LATERAL (SELECT md5(concat_ws(':','notes',t.owner_user_id,t.id)) COLLATE "C" AS "feedId") key
          WHERE $2::timestamptz IS NULL OR (t.public_at,key."feedId")<($2,$3)
          ORDER BY t.public_at DESC,key."feedId" DESC LIMIT $4
        ) x ORDER BY x.at DESC,x."feedId" DESC LIMIT $4`,
        [JSON.stringify(people),before?.at,before?.id,limit,suspended])).rows;
    },
    async publicNote(id: string) {
      return (await rows(`WHERE n.id=$1 AND ${isPublic} AND p.hidden_at IS NULL`, [id]))[0];
    },
    // Messages come before notes in the lock order. Read again in a second statement.
    async lockNote(id: string) {
      await db.query(`SELECT m.id FROM notes n JOIN room_messages m ON m.id=n.message_id WHERE n.id=$1
        FOR SHARE OF m`, [id]);
      await db.query('SELECT id FROM notes WHERE id=$1 FOR NO KEY UPDATE', [id]);
      return this.note(id);
    },
    shareNote(id: string, shared: boolean) {
      return db.query('UPDATE notes SET is_shared=$2 WHERE id=$1', [id, shared]);
    },
    async sharedNoteRoomIds(userId: string) {
      const { rows } = await db.query<{ roomId: string }>(`
        SELECT DISTINCT m.room_id AS "roomId" FROM notes n JOIN room_messages m ON m.id=n.message_id
        WHERE n.owner_user_id=$1 AND n.is_shared AND m.room_id IS NOT NULL`, [userId]);
      return rows.map(row => row.roomId);
    },
    clearGroupShares(userId: string, groupId: string, roomIds: string[]) {
      return db.query(`UPDATE notes n SET is_shared=false FROM room_messages m
        WHERE n.message_id=m.id AND n.owner_user_id=$1 AND n.is_shared
          AND (m.group_id=$2 OR m.room_id=ANY($3))`, [userId, groupId, roomIds]);
    },
    // public_at is kept after "no", so that a page of the public list can still be continued.
    setNoteStatus(id: string, status: NoteStatus) {
      return db.query(`UPDATE notes SET public_status=$2::varchar,
        public_at=CASE WHEN $2::varchar='agreed' THEN clock_timestamp() ELSE public_at END WHERE id=$1`, [id, status]);
    },
    deleteNote(id: string) {
      return db.query('DELETE FROM notes WHERE id=$1', [id]);
    },
    // Cursors: the database compares, which keeps the microseconds. Undefined: not a note of this list.
    async myNotes(userId: string, limit: number, before?: string) {
      if (before && !(await db.query('SELECT 1 FROM notes WHERE id=$1 AND owner_user_id=$2', [before, userId])).rowCount)
        return;
      return rows(`WHERE n.owner_user_id=$1
        AND ($3::uuid IS NULL OR (n.created_at,n.id)<(SELECT created_at,id FROM notes WHERE id=$3))
        ORDER BY n.created_at DESC,n.id DESC LIMIT $2`, [userId, limit, before ?? null]);
    },
    async groupNotes(groupId: string, roomIds: string[], memberIds: string[], limit: number, before?: string) {
      if (before && !(await db.query(`SELECT 1 FROM notes n JOIN room_messages m ON m.id=n.message_id
        WHERE n.id=$1 AND n.is_shared AND (m.group_id=$2 OR m.room_id=ANY($3))`, [before, groupId, roomIds])).rowCount)
        return;
      return rows(`WHERE n.is_shared AND (m.group_id=$1 OR m.room_id=ANY($2)) AND n.owner_user_id=ANY($3)
        AND ($5::uuid IS NULL OR (n.created_at,n.id)<(SELECT created_at,id FROM notes WHERE id=$5))
        ORDER BY n.created_at DESC,n.id DESC LIMIT $4`, [groupId, roomIds, memberIds, limit, before ?? null]);
    },
    async publicNotes(limit: number, before?: string) {
      if (before && !(await db.query('SELECT 1 FROM notes WHERE id=$1 AND public_at IS NOT NULL', [before])).rowCount)
        return;
      return rows(`WHERE ${isPublic} AND n.post_id IS NULL
        AND ($2::uuid IS NULL OR (n.public_at,n.id)<(SELECT public_at,id FROM notes WHERE id=$2))
        ORDER BY n.public_at DESC,n.id DESC LIMIT $1`, [limit, before ?? null]);
    },
    // shortcut: the newest 100 without paging, add a cursor when someone has more.
    notesAbout(userId: string) {
      return rows(`WHERE m.sender_user_id=$1 AND n.public_status<>'none' AND p.hidden_at IS NULL
        ORDER BY n.created_at DESC,n.id DESC LIMIT 100`, [userId]);
    },
    async ownNotes(userId: string) {
      return (await db.query(
        `SELECT n.created_at AS "createdAt",CASE WHEN n.is_shared THEN 'group' ELSE 'private' END AS share,
           n.public_status AS "publicStatus",n.public_at AS "publicAt",
           CASE WHEN m.sender_user_id=$1 THEN m.body END AS text
         FROM notes n JOIN room_messages m ON m.id=n.message_id AND m.deleted_at IS NULL
         WHERE n.owner_user_id=$1 ORDER BY n.created_at,n.id`, [userId])).rows;
    },
  };
}
