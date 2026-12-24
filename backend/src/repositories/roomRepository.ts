import {transactional,type Pool,type Database} from '../platform/db.ts'
type Id={id:string}

function methods(db:Database){return {
    messages(roomId: string) {
      return db.query<
        Id & {
          body: string;
          message_type: string;
          created_at: Date;
          sender_user_id: string | null;
          display_name: string | null;
          username: string | null;
          avatar_url: string | null;
        }
      >(
        `
        SELECT
          rm.id,
          rm.body,
          rm.message_type,
          rm.created_at,
          rm.sender_user_id,
          up.display_name,
          up.username,
          up.avatar_url
        FROM room_messages rm
        LEFT JOIN user_profiles up ON up.user_id = rm.sender_user_id
        WHERE rm.room_id = $1
          AND rm.deleted_at IS NULL
        ORDER BY rm.created_at DESC
        LIMIT 50
      `,
        [roomId],
      );
    },
    roomCount(userId: string) {
      return db.query<{ count: string }>(
        `SELECT COUNT(DISTINCT room_id) as count FROM room_members WHERE user_id = $1`,
        [userId],
      );
    },
    upsertAchievement(code: string, name: string, description: string, rarity: string, count: number) {
      return db.query<Id>(
        `INSERT INTO achievements (code, name, description, rarity, condition_type, condition_value)
           VALUES ($1, $2, $3, $4, 'rooms', $5)
           ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code
           RETURNING id`,
        [code, name, description, rarity, count],
      );
    },
    award(userId: string, achievementId: string) {
      return db.query<Id>(
        `INSERT INTO user_achievements (user_id, achievement_id)
           VALUES ($1, $2)
           ON CONFLICT (user_id, achievement_id) DO NOTHING
           RETURNING id`,
        [userId, achievementId],
      );
    },
    knowledgeFeed() {
      return db.query<
        Id & {
          body: string;
          created_at: Date;
          message_type: string;
          room_id: string;
          room_title: string;
          sender_name: string | null;
          reaction_count: string;
        }
      >(`SELECT rm.id, rm.body, rm.created_at, rm.message_type, rm.room_id,
            sr.title AS room_title,
            up.display_name AS sender_name,
            COUNT(mr.user_id) AS reaction_count
     FROM room_messages rm
     LEFT JOIN study_rooms sr ON sr.id = rm.room_id
     LEFT JOIN user_profiles up ON up.user_id = rm.sender_user_id
     LEFT JOIN message_reactions mr ON mr.message_id = rm.id
     WHERE rm.deleted_at IS NULL
       AND rm.message_type IN ('ai', 'text')
     GROUP BY rm.id, sr.title, up.display_name
     HAVING COUNT(mr.user_id) >= 1 OR rm.message_type = 'ai'
     ORDER BY reaction_count DESC, rm.created_at DESC
     LIMIT 10`);
    },
    persistChat(roomId: string, sessionId: string, userId: string, body: string) {
      return db.query<{ id: string; created_at: Date }>(
        `INSERT INTO room_messages (room_id, session_id, sender_user_id, message_type, body)
         VALUES ($1, $2, $3, 'text', $4) RETURNING id, created_at`,
        [roomId, sessionId, userId, body],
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

}}
export function createRoomRepository(pool:Pool){return transactional(pool,methods)}
export type RoomRepository=ReturnType<typeof createRoomRepository>
