import type {Database} from '../platform/db.ts'
import type {RoomRepository} from '../repositories/roomRepository.ts'
export function createRoomService(repo:RoomRepository){
async function unlockRoomMilestone(userId:string,tx:Database){
const client=repo.within(tx)
      let unlockedAchievement = null;
      try {
        const roomCountResult = await client.roomCount(userId);
        const roomCount = Number(roomCountResult.rows[0].count);

        const MILESTONES = [
          {
            count: 1,
            code: 'first_room',
            name: 'First Step',
            description: 'Joined your first study room',
            rarity: 'common',
          },
          {
            count: 5,
            code: 'five_rooms',
            name: 'Regular',
            description: 'Joined 5 different study rooms',
            rarity: 'common',
          },
          {
            count: 10,
            code: 'ten_rooms',
            name: 'Dedicated Learner',
            description: 'Joined 10 different study rooms',
            rarity: 'rare',
          },
          {
            count: 25,
            code: 'twenty_five_rooms',
            name: 'Study Veteran',
            description: 'Joined 25 different study rooms',
            rarity: 'epic',
          },
        ];

        const milestone = MILESTONES.find((m) => m.count === roomCount);
        if (milestone) {
          const achResult = await client.upsertAchievement(
            milestone.code,
            milestone.name,
            milestone.description,
            milestone.rarity,
            milestone.count,
          );
          const achievementId = achResult.rows[0].id;
          const inserted = await client.award(userId, achievementId);
          if (inserted.rows.length > 0) {
            unlockedAchievement = {
              name: milestone.name,
              description: milestone.description,
              code: milestone.code,
              rarity: milestone.rarity,
            };
          }
        }
      } catch (_) {
        // Achievement errors are non-fatal
      }

return unlockedAchievement
}
return {unlockRoomMilestone}}