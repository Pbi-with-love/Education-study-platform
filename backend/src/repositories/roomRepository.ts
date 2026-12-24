import {transactional,type Pool,type Database} from '../platform/db.ts'
type Id={id:string}

function methods(db:Database){return {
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

}}
export function createRoomRepository(pool:Pool){return transactional(pool,methods)}
export type RoomRepository=ReturnType<typeof createRoomRepository>
