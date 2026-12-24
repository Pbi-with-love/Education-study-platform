import type { ProgressRepository } from './repository.ts';
import type { Database } from '../../platform/db.ts';
import type { Identity } from '../identity/index.ts';
import type { Rooms } from '../rooms/index.ts';
import type { Sessions, UnlockedAchievement } from '../sessions/index.ts';
import type { Discussion } from '../discussion/index.ts';
export type Dependencies = {
  identity: Pick<Identity, 'publicProfiles' | 'ownProfile'>;
  rooms: Pick<Rooms, 'countJoinedRooms' | 'topicsByIds'>;
  sessions: Pick<Sessions, 'studyMinutesByDay' | 'totalStudyMinutes'>;
  discussion: Pick<Discussion, 'countMessages'>;
};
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

export function createProgressService({
  repo,
  identity,
  rooms,
  sessions,
  discussion,
}: Dependencies & { repo: ProgressRepository }) {
  async function getUserProfile(userId: string) {
    const user = await identity.ownProfile(userId);
    const roomsJoined = await rooms.countJoinedRooms(userId);
    const messagesSent = await discussion.countMessages(userId);
    const achievements = (await repo.profileAchievements(userId)).rows;
    return {
      ok: true,
      user,
      stats: { roomsJoined, messagesSent, achievementCount: achievements.length },
      achievements,
    };
  }
  async function unlockRoomMilestone(userId: string, tx: Database): Promise<UnlockedAchievement | null> {
    const client = repo.within(tx);
    let unlockedAchievement = null;
    try {
      const roomCount = await rooms.countJoinedRooms(userId, tx);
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
    } catch {
      // Achievement errors are non-fatal
    }

    return unlockedAchievement;
  }
  async function getUserMetrics(userId: string) {
    const dailyResult = await repo.daily(userId);

    let weeklyMinutes = [];
    let focusMinutes = 0;
    let currentStreak = 0;

    if (dailyResult.rows.length > 0) {
      weeklyMinutes = dailyResult.rows.toReversed().map((r) => ({
        date: r.date,
        minutes: Number(r.minutes || 0),
      }));
      focusMinutes = dailyResult.rows.reduce((sum, r) => sum + Number(r.focus_minutes || 0), 0);
      for (const r of dailyResult.rows) {
        if (r.streak_day_hit) currentStreak++;
        else break;
      }
    } else {
      weeklyMinutes = (await sessions.studyMinutesByDay(userId)).toReversed();
    }
    const totalMinutes = await sessions.totalStudyMinutes(userId);
    return {
      ok: true,
      weeklyMinutes,
      totalMinutes,
      focusMinutes: focusMinutes || Math.round(totalMinutes * 0.75),
      roomsJoined: await rooms.countJoinedRooms(userId),
      currentStreak,
      messagesSent: await discussion.countMessages(userId),
    };
  }

  async function getSkillTree(userId: string) {
    const result = await repo.skills(userId);
    const topics = await rooms.topicsByIds(result.rows.map((row) => row.topic_id));

    return {
      ok: true,
      skills: result.rows.map((r) => ({
        ...topics.get(r.topic_id),
        proficiencyScore: Number(r.proficiency_score || 0),
        confidenceScore: Number(r.confidence_score || 0),
        sessionsJoined: Number(r.sessions_joined || 0),
        totalMinutes: Number(r.total_minutes || 0),
      })),
    };
  }

  async function getUserFeed(userId: string) {
    const result = await repo.feed(userId);

    const actors = await identity.publicProfiles(result.rows.flatMap((row) => row.actor_user_id ?? []));
    return {
      ok: true,
      feed: result.rows.map(({ actor_user_id, ...row }) => {
        const actor = actor_user_id ? actors.get(actor_user_id) : undefined;
        return {
          ...row,
          actor_name: actor?.displayName ?? null,
          actor_avatar: actor?.avatarUrl ?? null,
        };
      }),
    };
  }

  async function getUserAchievements(userId: string) {
    const result = await repo.achievements(userId);

    return { ok: true, achievements: result.rows };
  }

  return {
    getUserMetrics,
    getUserProfile,
    unlockRoomMilestone,
    getSkillTree,
    getUserFeed,
    getUserAchievements,
  };
}
export type ProgressService = ReturnType<typeof createProgressService>;
