import type { BoardQuery, BoardPublish, BoardTarget, NoteStatus } from '@nexus/contracts';
import { transactional, type Pool, type Database } from '../../../platform/db.ts';
type Id = { id: string };

export type Place = { roomId: string } | { groupId: string };
function location(place: Place) {
  return 'roomId' in place ? { column: 'room_id', value: place.roomId } : { column: 'group_id', value: place.groupId };
}

export type NoteRow = {
  id: string; ownerId: string; messageId: string; isShared: boolean; status: NoteStatus; createdAt: Date;
  body: string; saidAt: Date; senderId: string | null; roomId: string | null; groupId: string | null;
  question: string | null; postId: string | null; postTitle: string | null; postVersion: number | null; postHidden: boolean;
};
export type PostRow = {
  id: string; authorId: string; title: string; body: string; version: number; hidden: boolean;
  editedAt: Date | null; publishedAt: Date; at: string;
};
// The one place that says whether a note is visible. Every list and command of notes starts from it.
// Only the text of the question is read, never who asked it.
const liveNotes = `SELECT n.id,n.owner_user_id AS "ownerId",n.message_id AS "messageId",n.is_shared AS "isShared",
    n.public_status AS status,n.created_at AS "createdAt",m.body,m.created_at AS "saidAt",m.sender_user_id AS "senderId",
    m.room_id AS "roomId",m.group_id AS "groupId",q.body AS question,n.post_id AS "postId",p.title AS "postTitle",
    p.version AS "postVersion",p.hidden_at IS NOT NULL AS "postHidden"
  FROM notes n JOIN room_messages m ON m.id=n.message_id AND m.deleted_at IS NULL
  LEFT JOIN questions q ON q.id=m.question_id AND q.deleted_at IS NULL
  LEFT JOIN posts p ON p.id=n.post_id`;
// Public: the contributor agrees and still has an account.
const isPublic = `n.public_status='agreed' AND m.sender_user_id IS NOT NULL`;

function noteMethods(db: Database) {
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

function methods(db: Database) {
  const notes = noteMethods(db);
  return {
    ...notes,
    ...boardMethods(db),
    ...postMethods(db),
    // Erases what the user had already deleted and locks what stays, in lock order.
    async forgetAuthor(userId: string) {
      await db.query('SELECT id FROM questions WHERE author_user_id=$1 ORDER BY id FOR NO KEY UPDATE', [userId]);
      await db.query('DELETE FROM questions WHERE author_user_id=$1 AND deleted_at IS NOT NULL AND hidden_at IS NULL', [userId]);
      await db.query('SELECT id FROM room_messages WHERE sender_user_id=$1 ORDER BY id FOR NO KEY UPDATE', [userId]);
      await db.query('DELETE FROM room_messages WHERE sender_user_id=$1 AND deleted_at IS NOT NULL AND hidden_at IS NULL', [userId]);
      await db.query('SELECT id FROM board_questions WHERE author_user_id=$1 ORDER BY id FOR UPDATE', [userId]);
      await db.query('SELECT id FROM board_answers WHERE author_user_id=$1 ORDER BY id FOR NO KEY UPDATE', [userId]);
      await db.query('DELETE FROM board_answers WHERE author_user_id=$1 AND removed_at IS NOT NULL', [userId]);
    },
    async visibleRoomMessagesBy(userId: string) {
      const { rows } = await db.query<{ roomId: string; messageIds: string[] }>(`
        SELECT room_id AS "roomId",array_agg(id ORDER BY id) AS "messageIds"
        FROM room_messages WHERE sender_user_id=$1 AND room_id IS NOT NULL AND deleted_at IS NULL AND hidden_at IS NULL
        GROUP BY room_id`, [userId]);
      return rows;
    },
    async ownData(userId: string) {
      const rows = async (sql: string) => (await db.query(sql, [userId])).rows;
      // Reactions and votes name only the room: what they point to is usually somebody else's.
      return {
        messages: await rows(`SELECT id,group_id AS "groupId",room_id AS "roomId",body,created_at AS "createdAt",deleted_at AS "deletedAt"
          FROM room_messages WHERE sender_user_id=$1 ORDER BY created_at,id`),
        questions: await rows(`SELECT id,room_id AS "roomId",body,is_anonymous AS "isAnonymous",created_at AS "createdAt",
          deleted_at AS "deletedAt" FROM questions WHERE author_user_id=$1 ORDER BY created_at,id`),
        reactions: await rows(`SELECT m.room_id AS "roomId",r.reaction_code AS reaction,r.created_at AS "createdAt"
          FROM message_reactions r JOIN room_messages m ON m.id=r.message_id WHERE r.user_id=$1 ORDER BY r.created_at,r.message_id`),
        votes: await rows(`SELECT q.room_id AS "roomId",v.created_at AS "createdAt"
          FROM question_votes v JOIN questions q ON q.id=v.question_id WHERE v.user_id=$1 ORDER BY v.created_at,v.question_id`),
        notes: await notes.ownNotes(userId),
        posts: await rows(`SELECT title,body,published_at AS "publishedAt",edited_at AS "editedAt" FROM posts
          WHERE author_user_id=$1 ORDER BY published_at,id`),
        postMarks: await rows('SELECT created_at AS "createdAt" FROM post_marks WHERE user_id=$1 ORDER BY created_at,post_id'),
        boardQuestions: await rows(`SELECT id,body,is_anonymous AS "isAnonymous",created_at AS "createdAt"
          FROM board_questions WHERE author_user_id=$1 ORDER BY created_at,id`),
        boardAnswers: await rows(`SELECT id,body,created_at AS "createdAt" FROM board_answers
          WHERE author_user_id=$1 ORDER BY created_at,id`),
      };
    },
    insertQuestion(roomId: string, sessionId: string, userId: string, body: string, anonymous: boolean) {
      return db.query<Id>(`INSERT INTO questions(room_id,session_id,author_user_id,body,is_anonymous)
        VALUES($1,$2,$3,$4,$5) RETURNING id`, [roomId,sessionId,userId,body,anonymous]);
    },
    async reportedContent(type: 'question' | 'message', id: string) {
      const result = await db.query<{ roomId: string | null; groupId: string | null; authorUserId: string | null; text: string; isAnonymous: boolean }>(
        type === 'question'
          ? `SELECT room_id AS "roomId",NULL AS "groupId",author_user_id AS "authorUserId",body AS text,is_anonymous AS "isAnonymous"
             FROM questions WHERE id=$1`
          : `SELECT room_id AS "roomId",group_id AS "groupId",sender_user_id AS "authorUserId",body AS text,false AS "isAnonymous"
             FROM room_messages WHERE id=$1`, [id]);
      return result.rows[0] ?? null;
    },
    messageLink(place: Place, id: string) {
      const {column,value} = location(place);
      return db.query<{ question_id: string | null; session_id: string | null }>(
        `SELECT question_id,session_id FROM room_messages WHERE ${column}=$1 AND id=$2`, [value,id]);
    },
    async isSender(id: string, userId: string) {
      return !!(await db.query('SELECT 1 FROM room_messages WHERE id=$1 AND sender_user_id=$2', [id,userId])).rowCount;
    },
    async deleteMessage(place: Place, id: string, hide = false) {
      const {column,value} = location(place);
      const result = await db.query<{ question_id: string | null }>(`UPDATE room_messages SET deleted_at=clock_timestamp(),
        hidden_at=CASE WHEN $3 THEN clock_timestamp() END
        WHERE ${column}=$1 AND id=$2 AND deleted_at IS NULL RETURNING question_id`, [value,id,hide]);
      if (!hide && !result.rowCount)
        await db.query(`UPDATE room_messages SET hidden_at=NULL WHERE ${column}=$1 AND id=$2 AND hidden_at IS NOT NULL`,[value,id]);
      return result;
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
    async lockContent(place: Place, type: 'question'|'message', id: string) {
      const {column,value} = location(place);
      if (type === 'question') {
        await db.query('SELECT id FROM questions WHERE room_id=$1 AND id=$2 FOR NO KEY UPDATE',[value,id]);
      } else {
        const link = (await this.messageLink(place,id)).rows[0];
        if (link?.question_id) await db.query('SELECT id FROM questions WHERE id=$1 FOR NO KEY UPDATE',[link.question_id]);
        await db.query(`SELECT id FROM room_messages WHERE ${column}=$1 AND id=$2 FOR NO KEY UPDATE`,[value,id]);
      }
      return (await db.query<{ hidden: boolean; deleted: boolean }>(type === 'question'
        ? 'SELECT hidden_at IS NOT NULL AS hidden,deleted_at IS NOT NULL AS deleted FROM questions WHERE room_id=$1 AND id=$2'
        : `SELECT hidden_at IS NOT NULL AS hidden,deleted_at IS NOT NULL AS deleted FROM room_messages WHERE ${column}=$1 AND id=$2`,
      [value,id])).rows[0];
    },
    restoreContent(type: 'question'|'message', id: string) {
      return db.query(type === 'question'
        ? 'UPDATE questions SET hidden_at=NULL,deleted_at=NULL WHERE id=$1 AND hidden_at IS NOT NULL'
        : 'UPDATE room_messages SET hidden_at=NULL,deleted_at=NULL WHERE id=$1 AND hidden_at IS NOT NULL',[id]);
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
    messageSender(messageId: string) {
      return db.query<{ senderId: string | null; groupId: string | null }>(
        'SELECT sender_user_id AS "senderId",group_id AS "groupId" FROM room_messages WHERE id=$1', [messageId]);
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
    countMessages(userId: string) {
      return db.query<{ count: string }>(
        'SELECT COUNT(*) AS count FROM room_messages WHERE sender_user_id=$1 AND deleted_at IS NULL',
        [userId],
      );
    },
    reactions(messageIds: string[]) {
      return db.query<{ message_id: string; user_id: string; reaction_code: string }>(
        'SELECT message_id,user_id,reaction_code FROM message_reactions WHERE message_id=ANY($1)',
        [messageIds],
      );
    },
    // Compared in SQL: a Date would cut created_at to milliseconds and skip or repeat messages.
    messages(place: Place, limit: number, before?: string) {
      const {column,value} = location(place);
      return db.query<
        Id & {
          body: string;
          message_type: string;
          created_at: Date;
          question_id: string | null;
          sender_user_id: string | null;
        }
      >(
        `
        SELECT
          rm.id,
          rm.question_id,
          rm.body,
          rm.message_type,
          rm.created_at,
          rm.sender_user_id
        FROM room_messages rm
        WHERE rm.${column} = $1
          AND rm.deleted_at IS NULL
          AND ($3::uuid IS NULL
            OR (rm.created_at, rm.id) < (SELECT created_at, id FROM room_messages WHERE id = $3 AND ${column}=$1))
        ORDER BY rm.created_at DESC, rm.id DESC
        LIMIT $2
      `,
        [value, limit, before],
      );
    },
    mentions(ids: string[]) {
      return db.query<{message_id:string; user_id:string}>(
        'SELECT message_id,user_id FROM message_mentions WHERE message_id=ANY($1) ORDER BY user_id',[ids]);
    },
    addMentions(id: string, ids: string[]) {
      return db.query('INSERT INTO message_mentions(message_id,user_id) SELECT $1,unnest($2::uuid[])',[id,ids]);
    },
    knowledgeFeed(roomIds: string[]) {
      return db.query<
        Id & {
          body: string;
          created_at: Date;
          message_type: string;
          room_id: string | null;
          sender_user_id: string | null;
          reaction_count: string;
        }
      >(
        `SELECT rm.id, rm.body, rm.created_at, rm.message_type, rm.room_id,
            rm.sender_user_id,
            COUNT(mr.user_id) AS reaction_count
     FROM room_messages rm
     LEFT JOIN message_reactions mr ON mr.message_id = rm.id
     WHERE rm.deleted_at IS NULL AND rm.room_id = ANY($1)
       AND rm.message_type = 'text'
     GROUP BY rm.id
     HAVING COUNT(mr.user_id) >= 1
     ORDER BY reaction_count DESC, rm.created_at DESC
     LIMIT 10`,
        [roomIds],
      );
    },
    // No row back means this sender has already used the client id.
    persistChat(place: Place, sessionId: string | null, userId: string, body: string, clientMessageId?: string, questionId?: string) {
      const {column,value} = location(place);
      return db.query<{ id: string; created_at: Date }>(
        `INSERT INTO room_messages (${column}, session_id, sender_user_id, message_type, body, client_message_id, question_id)
         VALUES ($1, $2, $3, 'text', $4, $5, $6)
         ON CONFLICT (sender_user_id, client_message_id) WHERE client_message_id IS NOT NULL DO NOTHING
         RETURNING id, created_at`,
        [value, sessionId, userId, body, clientMessageId, questionId],
      );
    },
    byClientId(userId: string, clientMessageId: string) {
      return db.query<
        Id & { question_id: string | null; room_id: string | null; group_id: string | null; session_id: string | null; body: string; created_at: Date; deleted_at: Date | null }
      >(
        `SELECT id, question_id, room_id, group_id, session_id, body, created_at, deleted_at FROM room_messages
         WHERE sender_user_id=$1 AND client_message_id=$2`,
        [userId, clientMessageId],
      );
    },
    liveMessage(roomId: string, messageId: string) {
      return db.query<Id>(
        'SELECT id FROM room_messages WHERE room_id=$1 AND id=$2 AND deleted_at IS NULL FOR SHARE',
        [roomId, messageId],
      );
    },
    addReaction(messageId: string, userId: string, reaction: string) {
      return db.query<Record<string, never>>(
        `INSERT INTO message_reactions (message_id, user_id, reaction_code)
           VALUES ($1, $2, $3)
           ON CONFLICT (message_id, user_id, reaction_code) DO NOTHING`,
        [messageId, userId, reaction],
      );
    },
    removeReaction(messageId: string, userId: string, reaction: string) {
      return db.query<Record<string, never>>(
        `DELETE FROM message_reactions
           WHERE message_id = $1 AND user_id = $2 AND reaction_code = $3`,
        [messageId, userId, reaction],
      );
    },
  };
}
export function createDiscussionRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type DiscussionRepository = ReturnType<typeof createDiscussionRepository>;

export async function contentStates(targets: {targetType: string; targetId: string}[], tx: Database) {
  const ids = (type: string) => targets.filter(t=>t.targetType===type).map(t=>t.targetId);
  const { rows } = await tx.query<{ id: string; type: string; state: 'visible'|'hidden'|'gone' }>(
    `SELECT id,type,CASE WHEN hidden_at IS NOT NULL THEN 'hidden' WHEN deleted_at IS NULL THEN 'visible' ELSE 'gone' END AS state
     FROM (SELECT id,'question' AS type,hidden_at,deleted_at FROM questions WHERE id=ANY($1)
       UNION ALL SELECT id,'message',hidden_at,deleted_at FROM room_messages WHERE id=ANY($2)
       UNION ALL SELECT id,'board_question',hidden_at,NULL FROM board_questions WHERE id=ANY($3)
       UNION ALL SELECT id,'board_answer',hidden_at,removed_at FROM board_answers WHERE id=ANY($4)
       UNION ALL SELECT id,'post',hidden_at,NULL FROM posts WHERE id=ANY($5)) texts`,
    [ids('question'),ids('message'),ids('board_question'),ids('board_answer'),ids('post')]);
  return new Map(rows.map(row=>[row.type+row.id,row.state]));
}

type BoardRow = { id: string; body: string; author: string | null; at: string };
export type BoardQuestionRow = BoardRow & {
  topicId: string; isAnonymous: boolean; isMine: boolean; answerCount: number; acceptedId: string | null;
};
export type BoardAnswerRow = BoardRow & { isAccepted: boolean };
const utcBoard = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;
const liveAnswer = 'removed_at IS NULL AND hidden_at IS NULL';
const answerFields = `id,body,author_user_id AS author,is_accepted AS "isAccepted",
  to_char(created_at AT TIME ZONE 'UTC',${utcBoard}) AS at`;

function boardMethods(db: Database) {
  return {
    boardSnapshot() {
      return db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    },
    async candidates(me: string) {
      return (await db.query<{ questionId: string; roomId: string; sessionId: string; body: string;
        isAnonymous: boolean; askedAt: Date; answerCount: number }>(`
        SELECT q.id AS "questionId",q.room_id AS "roomId",q.session_id AS "sessionId",q.body,
          q.is_anonymous AS "isAnonymous",q.created_at AS "askedAt",
          (SELECT count(*)::int FROM room_messages m WHERE m.question_id=q.id AND m.deleted_at IS NULL) AS "answerCount"
        FROM questions q WHERE q.author_user_id=$1 AND q.deleted_at IS NULL AND q.accepted_message_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM board_questions b WHERE b.question_id=q.id)
        ORDER BY q.created_at DESC,q.id DESC`, [me])).rows;
    },
    async sourceQuestion(me: string, id: string) {
      await db.query('SELECT id FROM questions WHERE id=$1 AND author_user_id=$2 FOR NO KEY UPDATE', [id,me]);
      return (await db.query<{ sessionId: string; anonymous: boolean; accepted: boolean; boardId: string | null; hidden: boolean }>(
        `SELECT q.session_id AS "sessionId",q.is_anonymous AS anonymous,q.accepted_message_id IS NOT NULL AS accepted,
          b.id AS "boardId",b.hidden_at IS NOT NULL AS hidden FROM questions q
          LEFT JOIN board_questions b ON b.question_id=q.id WHERE q.id=$1 AND q.author_user_id=$2 AND q.deleted_at IS NULL`,
        [id,me])).rows[0];
    },
    async publish(me: string, input: BoardPublish, anonymous: boolean) {
      return (await db.query<Id>(`INSERT INTO board_questions(question_id,author_user_id,is_anonymous,topic_id,body)
        VALUES($1,$2,$3,$4,$5) RETURNING id`,[input.questionId,me,anonymous,input.topicId,input.body])).rows[0].id;
    },
    async boardPage(me: string, query: BoardQuery, id?: string) {
      const [at,key] = query.before?.split('_') ?? [];
      return (await db.query<BoardQuestionRow>(`
        SELECT q.id,q.body,q.topic_id AS "topicId",q.is_anonymous AS "isAnonymous",
          CASE WHEN q.is_anonymous THEN NULL ELSE q.author_user_id END AS author,
          coalesce(q.author_user_id=$1,false) AS "isMine",to_char(q.created_at AT TIME ZONE 'UTC',${utcBoard}) AS at,
          (SELECT count(*)::int FROM board_answers WHERE board_question_id=q.id AND ${liveAnswer}) AS "answerCount",
          (SELECT id FROM board_answers WHERE board_question_id=q.id AND is_accepted AND ${liveAnswer}) AS "acceptedId"
        FROM board_questions q WHERE q.hidden_at IS NULL AND ($2::uuid IS NULL OR q.id=$2)
          AND ($3::uuid IS NULL OR q.topic_id=$3) AND (NOT $4 OR q.author_user_id=$1)
          AND (NOT $5 OR NOT EXISTS (SELECT 1 FROM board_answers WHERE board_question_id=q.id AND ${liveAnswer}))
          AND ($6::timestamptz IS NULL OR (q.created_at,q.id)<($6,$7::uuid))
        ORDER BY q.created_at DESC,q.id DESC LIMIT 21`,[me,id,query.topicId,!!query.mine,!!query.unanswered,at,key])).rows;
    },
    async boardAnswers(id: string, before?: string) {
      const [at,key] = before?.split('_') ?? [];
      return (await db.query<BoardAnswerRow>(`SELECT ${answerFields} FROM board_answers
        WHERE board_question_id=$1 AND ${liveAnswer} AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid))
        ORDER BY created_at DESC,id DESC LIMIT 21`, [id,at,key])).rows;
    },
    async acceptedAnswers(ids: string[]) {
      return (await db.query<BoardAnswerRow>(`SELECT ${answerFields} FROM board_answers
        WHERE id=ANY($1) AND is_accepted AND ${liveAnswer}`,[ids])).rows;
    },
    async lockBoard(id: string, mode: 'answer'|'withdraw'|'edit') {
      const lock = mode==='answer' ? 'KEY SHARE' : mode==='withdraw' ? 'UPDATE' : 'NO KEY UPDATE';
      await db.query(`SELECT id FROM board_questions WHERE id=$1 FOR ${lock}`,[id]);
    },
    async boardOwner(id: string, me: string) {
      return (await db.query<{ mine: boolean }>(`SELECT author_user_id=$2 AS mine FROM board_questions
        WHERE id=$1 AND hidden_at IS NULL`,[id,me])).rows[0];
    },
    async recipient(id: string) {
      return (await db.query<{ asker: string | null }>(`SELECT author_user_id AS asker FROM board_questions
        WHERE id=$1 AND hidden_at IS NULL`,[id])).rows[0];
    },
    async addAnswer(id: string, me: string, body: string) {
      return (await db.query<BoardAnswerRow>(`INSERT INTO board_answers(board_question_id,author_user_id,body)
        VALUES($1,$2,$3) ON CONFLICT(board_question_id,author_user_id) DO NOTHING RETURNING ${answerFields}`,[id,me,body])).rows[0];
    },
    async answerParent(answer: string) {
      return (await db.query<{ id: string }>('SELECT board_question_id AS id FROM board_answers WHERE id=$1',[answer])).rows[0]?.id;
    },
    async answerToEdit(id: string, answer: string, me: string) {
      return (await db.query<{ mine: boolean; accepted: boolean }>(`SELECT author_user_id=$3 AS mine,is_accepted AS accepted
        FROM board_answers WHERE board_question_id=$1 AND id=$2 AND ${liveAnswer}`,[id,answer,me])).rows[0];
    },
    async acceptBoard(id: string, answer: string) {
      await db.query('UPDATE board_answers SET is_accepted=false WHERE board_question_id=$1 AND is_accepted',[id]);
      await db.query('UPDATE board_answers SET is_accepted=true WHERE id=$1',[answer]);
    },
    removeBoardAnswer(id: string, erase: boolean) {
      return db.query(erase ? 'DELETE FROM board_answers WHERE id=$1' :
        'UPDATE board_answers SET is_accepted=false,removed_at=clock_timestamp() WHERE id=$1',[id]);
    },
    withdraw(id: string) {
      return db.query('DELETE FROM board_questions WHERE id=$1',[id]);
    },
    async boardAnswerAuthor(id: string) {
      return (await db.query<{ author: string | null }>(`SELECT a.author_user_id AS author FROM board_answers a
        JOIN board_questions q ON q.id=a.board_question_id WHERE a.id=$1 AND a.removed_at IS NULL
        AND a.hidden_at IS NULL AND q.hidden_at IS NULL`,[id])).rows[0]?.author;
    },
    async boardReport(type: BoardTarget, id: string) {
      const question = type==='board_question';
      await db.query(question ? 'SELECT id FROM board_questions WHERE id=$1 FOR SHARE' :
        'SELECT q.id FROM board_questions q JOIN board_answers a ON a.board_question_id=q.id WHERE a.id=$1 FOR SHARE OF q',[id]);
      const row = (await db.query<{ authorUserId: string | null; text: string; isAnonymous: boolean }>(question
        ? `SELECT author_user_id AS "authorUserId",body AS text,is_anonymous AS "isAnonymous"
          FROM board_questions WHERE id=$1 AND hidden_at IS NULL`
        : `SELECT a.author_user_id AS "authorUserId",a.body AS text,false AS "isAnonymous" FROM board_answers a
          JOIN board_questions q ON q.id=a.board_question_id WHERE a.id=$1 AND a.removed_at IS NULL
          AND a.hidden_at IS NULL AND q.hidden_at IS NULL`,[id])).rows[0];
      return row ? { ...row, roomId: null, groupId: null } : null;
    },
    async hiddenBoard(type: BoardTarget, id: string) {
      return (await db.query<{hidden: boolean}>(type==='board_question'
        ? 'SELECT hidden_at IS NOT NULL AS hidden FROM board_questions WHERE id=$1'
        : 'SELECT hidden_at IS NOT NULL AS hidden FROM board_answers WHERE id=$1 AND removed_at IS NULL',[id])).rows[0];
    },
    moderateBoard(type: BoardTarget, id: string, hide: boolean) {
      return db.query(type==='board_question'
        ? 'UPDATE board_questions SET hidden_at=CASE WHEN $2 THEN clock_timestamp() END WHERE id=$1'
        : 'UPDATE board_answers SET hidden_at=CASE WHEN $2 THEN clock_timestamp() END,is_accepted=false WHERE id=$1',[id,hide]);
    },
  };
}

const postFields = `p.id,p.author_user_id AS "authorId",p.title,p.body,p.version,p.hidden_at IS NOT NULL AS hidden,
  p.edited_at AS "editedAt",p.published_at AS "publishedAt",to_char(p.published_at AT TIME ZONE 'UTC',${utcBoard}) AS at`;
const marks = `(SELECT count(*)::int FROM post_marks k WHERE k.post_id=p.id AND k.is_counted)`;

function postMethods(db: Database) {
  const notes = async (tail: string, values: unknown[]) => (await db.query<NoteRow>(`${liveNotes} ${tail}`, values)).rows;
  const posts = async (tail: string, values: unknown[]) =>
    (await db.query<PostRow>(`SELECT ${postFields} FROM posts p ${tail}`, values)).rows;
  return {
    // Read again after the wait, in a second statement.
    async lockPost(id: string, mode: 'share' | 'update') {
      await db.query(`SELECT id FROM posts WHERE id=$1 FOR ${mode === 'share' ? 'SHARE' : 'UPDATE'}`, [id]);
      return (await posts('WHERE p.id=$1', [id]))[0];
    },
    async post(id: string) {
      return (await posts('WHERE p.id=$1', [id]))[0];
    },
    async postOfNote(noteId: string) {
      return (await db.query<{ id: string | null }>('SELECT post_id AS id FROM notes WHERE id=$1', [noteId])).rows[0]?.id ?? null;
    },
    /** Messages first, then notes by id; the live ones are read again after the wait. */
    async lockNotes(ids: string[], postId: string | null) {
      const wanted = '(n.id=ANY($1) OR n.post_id=$2)';
      await db.query(`SELECT m.id FROM notes n JOIN room_messages m ON m.id=n.message_id WHERE ${wanted}
        ORDER BY m.id FOR SHARE OF m`, [ids, postId]);
      const locked = await db.query<{ id: string; postId: string | null }>(
        `SELECT n.id,n.post_id AS "postId" FROM notes n WHERE ${wanted} ORDER BY n.id FOR NO KEY UPDATE`, [ids, postId]);
      return { attached: locked.rows.filter(row => postId && row.postId === postId).map(row => row.id),
        rows: await notes(`WHERE ${wanted}`, [ids, postId]) };
    },
    attachedNotes(postId: string) {
      return notes('WHERE n.post_id=$1 ORDER BY m.created_at,m.id', [postId]);
    },
    quotes(postId: string) {
      return notes(`WHERE ${isPublic} AND n.post_id=$1 ORDER BY m.created_at,m.id`, [postId]);
    },
    async insertPost(authorId: string, title: string, body: string) {
      return (await db.query<Id>('INSERT INTO posts(author_user_id,title,body) VALUES($1,$2,$3) RETURNING id',
        [authorId, title, body])).rows[0].id;
    },
    rewritePost(id: string, title: string, body: string) {
      return db.query('UPDATE posts SET title=$2,body=$3,version=version+1,edited_at=clock_timestamp() WHERE id=$1',
        [id, title, body]);
    },
    attachNote(noteId: string, postId: string) {
      return db.query('UPDATE notes SET post_id=$2 WHERE id=$1', [noteId, postId]);
    },
    // A "no" stays; everything else is taken back.
    detachNotes(ids: string[]) {
      return db.query(`UPDATE notes SET post_id=NULL,
        public_status=CASE WHEN public_status='declined' THEN public_status ELSE 'none' END WHERE id=ANY($1)`, [ids]);
    },
    async askAgain(postId: string) {
      return (await db.query<{ id: string; senderId: string | null }>(`UPDATE notes n SET public_status='asked'
        FROM room_messages m WHERE n.post_id=$1 AND m.id=n.message_id AND n.public_status='agreed'
          AND m.sender_user_id IS DISTINCT FROM n.owner_user_id RETURNING n.id,m.sender_user_id AS "senderId"`,
        [postId])).rows;
    },
    deletePost(id: string) {
      return db.query('DELETE FROM posts WHERE id=$1', [id]);
    },
    // shortcut: every author of a post, to leave out the suspended ones; join a view above about 10,000.
    async postAuthors() {
      return (await db.query<Id>('SELECT DISTINCT author_user_id AS id FROM posts WHERE hidden_at IS NULL'))
        .rows.map(row => row.id);
    },
    postPage(authorId: string | null, without: string[], limit: number, before?: string) {
      const [at, id] = before?.split('_') ?? [];
      return posts(`WHERE p.hidden_at IS NULL AND ($1::uuid IS NULL OR p.author_user_id=$1) AND NOT p.author_user_id=ANY($2)
        AND ($3::timestamptz IS NULL OR (p.published_at,p.id)<($3,$4::uuid))
        ORDER BY p.published_at DESC,p.id DESC LIMIT $5`, [authorId, without, at ?? null, id ?? null, limit]);
    },
    async notableCandidates() {
      return (await db.query<PostRow & { marks: number }>(`SELECT ${postFields},${marks} AS marks FROM posts p
        WHERE p.hidden_at IS NULL AND p.published_at>=clock_timestamp()-interval '7 days' AND ${marks}>=5
        ORDER BY marks DESC,p.published_at DESC,p.id DESC LIMIT 100`)).rows;
    },
    async feedPosts(people: {userId: string; since: string}[], before: {at: string; id: string} | null, limit: number) {
      return (await db.query<PostRow & { feedId: string }>(`
        SELECT x.* FROM jsonb_to_recordset($1) who("userId" uuid,since timestamptz)
        CROSS JOIN LATERAL (
          SELECT ${postFields},key."feedId" FROM posts p
          CROSS JOIN LATERAL (SELECT md5(concat_ws(':','notes',p.author_user_id,p.id)) COLLATE "C" AS "feedId") key
          WHERE p.author_user_id=who."userId" AND p.published_at>=who.since AND p.hidden_at IS NULL
            AND ($2::timestamptz IS NULL OR (p.published_at,key."feedId")<($2,$3))
          ORDER BY p.published_at DESC,key."feedId" DESC LIMIT $4
        ) x ORDER BY x.at DESC,x."feedId" DESC LIMIT $4`,
        [JSON.stringify(people), before?.at, before?.id, limit])).rows;
    },
    async markStats(ids: string[], userId: string | null) {
      const { rows } = await db.query<{ id: string; count: number; mine: boolean | null }>(`SELECT post_id AS id,
        count(*) FILTER (WHERE is_counted)::int AS count,bool_or(is_counted) FILTER (WHERE user_id=$2) AS mine
        FROM post_marks WHERE post_id=ANY($1) GROUP BY post_id`, [ids, userId]);
      return new Map(rows.map(row => [row.id, row]));
    },
    async insertMark(postId: string, userId: string, counted: boolean) {
      return !!(await db.query(`INSERT INTO post_marks(post_id,user_id,is_counted) VALUES($1,$2,$3)
        ON CONFLICT DO NOTHING`, [postId, userId, counted])).rowCount;
    },
    deleteMark(postId: string, userId: string) {
      return db.query('DELETE FROM post_marks WHERE post_id=$1 AND user_id=$2', [postId, userId]);
    },
    setPostHidden(id: string, hide: boolean) {
      return db.query('UPDATE posts SET hidden_at=CASE WHEN $2 THEN clock_timestamp() END WHERE id=$1', [id, hide]);
    },
  };
}
