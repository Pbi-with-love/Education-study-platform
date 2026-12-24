import { transactional, type Pool, type Database } from '../../platform/db.ts';
type Id = { id: string };

function methods(db: Database) {
  return {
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
    messages(roomId: string, limit: number, before?: string) {
      return db.query<
        Id & {
          body: string;
          message_type: string;
          created_at: Date;
          sender_user_id: string | null;
        }
      >(
        `
        SELECT
          rm.id,
          rm.body,
          rm.message_type,
          rm.created_at,
          rm.sender_user_id
        FROM room_messages rm
        WHERE rm.room_id = $1
          AND rm.deleted_at IS NULL
          AND ($3::uuid IS NULL
            OR (rm.created_at, rm.id) < (SELECT created_at, id FROM room_messages WHERE id = $3))
        ORDER BY rm.created_at DESC, rm.id DESC
        LIMIT $2
      `,
        [roomId, limit, before],
      );
    },
    inRoom(roomId: string, messageId: string) {
      return db.query<Id>('SELECT id FROM room_messages WHERE room_id=$1 AND id=$2', [roomId, messageId]);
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
    persistChat(roomId: string, sessionId: string, userId: string, body: string, clientMessageId?: string) {
      return db.query<{ id: string; created_at: Date }>(
        `INSERT INTO room_messages (room_id, session_id, sender_user_id, message_type, body, client_message_id)
         VALUES ($1, $2, $3, 'text', $4, $5)
         ON CONFLICT (sender_user_id, client_message_id) WHERE client_message_id IS NOT NULL DO NOTHING
         RETURNING id, created_at`,
        [roomId, sessionId, userId, body, clientMessageId],
      );
    },
    byClientId(userId: string, clientMessageId: string) {
      return db.query<
        Id & { room_id: string; session_id: string; body: string; created_at: Date; deleted_at: Date | null }
      >(
        `SELECT id, room_id, session_id, body, created_at, deleted_at FROM room_messages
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
