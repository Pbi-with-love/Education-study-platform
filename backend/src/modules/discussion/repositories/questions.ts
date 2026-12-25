import type { Database } from '../../../platform/db.ts';
type Id = { id: string };

export function questionMethods(db: Database) {
  return {
    insertQuestion(roomId: string, sessionId: string, userId: string, body: string, anonymous: boolean) {
      return db.query<Id>(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
        VALUES($1,$2,$3,$4,$5) RETURNING id`, [roomId,sessionId,userId,body,anonymous]);
    },
    async deleteQuestion(id: string, hide = false) {
      const changed = await db.query(`UPDATE questions SET deleted_at=clock_timestamp(),accepted_message_id=NULL,
        hidden_at=CASE WHEN $2 THEN clock_timestamp() END WHERE id=$1 AND deleted_at IS NULL`, [id,hide]);
      if (!changed.rowCount) {
        if (!hide) await db.query('UPDATE questions SET hidden_at=NULL WHERE id=$1 AND hidden_at IS NOT NULL',[id]);
        return false;
      }
      await db.query('DELETE FROM question_votes WHERE question_id=$1', [id]);
      await db.query('UPDATE room_messages SET question_id=NULL WHERE question_id=$1', [id]);
      return true;
    },
    async lockQuestion(roomId: string, sessionId: string, id: string, includeDeleted = false) {
      const locked = await db.query<Id>(`SELECT id FROM questions WHERE room_id=$1 AND session_id=$2 AND id=$3
        FOR NO KEY UPDATE`, [roomId,sessionId,id]);
      if (!locked.rowCount || includeDeleted) return locked;
      return db.query<Id>('SELECT id FROM questions WHERE id=$1 AND deleted_at IS NULL', [id]);
    },
    async isAsker(id: string, userId: string) {
      return !!(await db.query('SELECT 1 FROM questions WHERE id=$1 AND author_user_id=$2', [id,userId])).rowCount;
    },
    async mine(sessionId: string, userId: string) {
      return (await db.query<{ askedIds: string[]; votedIds: string[] }>(`
        SELECT ARRAY(SELECT id FROM questions WHERE session_id=$1 AND deleted_at IS NULL AND author_user_id=$2 ORDER BY created_at,id) AS "askedIds",
          ARRAY(SELECT q.id FROM questions q JOIN question_votes v ON v.question_id=q.id
            WHERE q.session_id=$1 AND q.deleted_at IS NULL AND v.user_id=$2 ORDER BY q.created_at,q.id) AS "votedIds"`, [sessionId,userId])).rows[0];
    },
    vote(id: string, userId: string, wanted: boolean) {
      return db.query(wanted
        ? 'INSERT INTO question_votes(question_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING'
        : 'DELETE FROM question_votes WHERE question_id=$1 AND user_id=$2', [id,userId]);
    },
    askerOf(questionId: string) {
      return db.query<{ userId: string | null }>(
        'SELECT author_user_id AS "userId" FROM questions WHERE id=$1', [questionId]);
    },
    answer(id: string, messageId: string) {
      return db.query<{ sender_user_id: string | null }>(`SELECT sender_user_id FROM room_messages
        WHERE question_id=$1 AND id=$2 AND deleted_at IS NULL FOR SHARE`, [id,messageId]);
    },
    accept(id: string, messageId: string) {
      return db.query('UPDATE questions SET accepted_message_id=$2 WHERE id=$1 AND accepted_message_id IS DISTINCT FROM $2',
        [id,messageId]);
    },
    async questionCounts(sessionId: string) {
      return (await db.query<{total: number; answered: number}>(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM room_messages m WHERE m.question_id=q.id AND m.deleted_at IS NULL))::int AS answered
        FROM questions q WHERE session_id=$1 AND q.deleted_at IS NULL`, [sessionId])).rows[0];
    },
    // shortcut: the snapshot only includes the newest 100, but mine and totals cover the session.
    questions(sessionId: string, id?: string) {
      return db.query<Id & {
        body: string; created_at: Date; is_anonymous: boolean; author: string | null;
        votes: number; answers: number; message: string | null; answer: string; sent: Date; sender: string | null;
      }>(`SELECT q.id,q.body,q.created_at,q.is_anonymous,
          CASE WHEN is_anonymous THEN NULL ELSE author_user_id END AS author,
          (SELECT count(*)::int FROM question_votes WHERE question_id=q.id) AS votes,
          (SELECT count(*)::int FROM room_messages WHERE question_id=q.id AND deleted_at IS NULL) AS answers,
          m.id AS message,m.body AS answer,m.created_at AS sent,m.sender_user_id AS sender
        FROM questions q LEFT JOIN room_messages m ON m.id=q.accepted_message_id AND m.deleted_at IS NULL
        WHERE q.session_id=$1 AND q.deleted_at IS NULL AND ($2::uuid IS NULL OR q.id=$2) ORDER BY q.created_at DESC,q.id DESC LIMIT 100`,
        [sessionId,id]);
    },
  };
}
