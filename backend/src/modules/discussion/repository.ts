import { transactional, type Pool, type Database } from '../../platform/db.ts';
type Id = { id: string };

export type Place = { roomId: string } | { groupId: string };
function location(place: Place) {
  return 'roomId' in place ? { column: 'room_id', value: place.roomId } : { column: 'group_id', value: place.groupId };
}

function methods(db: Database) {
  return {
    // Erases what the user had already deleted and locks what stays, in lock order.
    async forgetAuthor(userId: string) {
      await db.query('SELECT id FROM questions WHERE author_user_id=$1 ORDER BY id FOR NO KEY UPDATE', [userId]);
      await db.query('DELETE FROM questions WHERE author_user_id=$1 AND deleted_at IS NOT NULL AND hidden_at IS NULL', [userId]);
      await db.query('SELECT id FROM room_messages WHERE sender_user_id=$1 ORDER BY id FOR NO KEY UPDATE', [userId]);
      await db.query('DELETE FROM room_messages WHERE sender_user_id=$1 AND deleted_at IS NOT NULL AND hidden_at IS NULL', [userId]);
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
       UNION ALL SELECT id,'message',hidden_at,deleted_at FROM room_messages WHERE id=ANY($2)) texts`,
    [ids('question'),ids('message')]);
  return new Map(rows.map(row=>[row.type+row.id,row.state]));
}
