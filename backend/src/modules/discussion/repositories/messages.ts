import { type Database } from '../../../platform/db.ts';
type Id = { id: string };

export type Place = { roomId: string } | { groupId: string };
export function location(place: Place) {
  return 'roomId' in place ? { column: 'room_id', value: place.roomId } : { column: 'group_id', value: place.groupId };
}

export function messageMethods(db: Database) {
  return {
    async visibleRoomMessagesBy(userId: string) {
      const { rows } = await db.query<{ roomId: string; messageIds: string[] }>(`
        SELECT room_id AS "roomId",array_agg(id ORDER BY id) AS "messageIds"
        FROM room_messages WHERE sender_user_id=$1 AND room_id IS NOT NULL AND deleted_at IS NULL AND hidden_at IS NULL
        GROUP BY room_id`, [userId]);
      return rows;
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
    messageSender(messageId: string) {
      return db.query<{ senderId: string | null; groupId: string | null }>(
        'SELECT sender_user_id AS "senderId",group_id AS "groupId" FROM room_messages WHERE id=$1', [messageId]);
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
