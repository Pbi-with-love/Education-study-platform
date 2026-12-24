import type { ProgressRepository } from './repository.ts';
import type { Database } from '../../platform/db.ts';
import type { Identity } from '../identity/index.ts';
import type { Rooms } from '../rooms/index.ts';
import type { Sessions, UnlockedAchievement } from '../sessions/index.ts';
import type { Discussion } from '../discussion/index.ts';
import type { DomainEvent, EventHandlers } from '../../platform/events.ts';
import { currentStreak, fillDays } from './policy.ts';
export type Dependencies = {
  identity: Pick<Identity, 'publicProfiles' | 'ownProfile' | 'timeZone' | 'userIds'>;
  rooms: Pick<Rooms, 'countJoinedRooms' | 'topicsByIds'>;
  sessions: Pick<Sessions, 'studyDays' | 'studyTotals' | 'openStaySince' | 'sessionUserIds'>;
  discussion: Pick<Discussion, 'countMessages'>;
  now?: () => Date;
};
const dayIn = (timeZone: string, at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);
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
  now = () => new Date(),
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
  async function getUserMetrics(userId: string, days: number) {
    const timeZone = await identity.timeZone(userId) ?? 'UTC';
    let daily = (await repo.daily(userId)).rows;
    const since = await sessions.openStaySince(userId);
    if (since) {
      // Nothing is stored for time still running, so those days are measured now.
      const from = dayIn(timeZone, since);
      daily = daily.filter((day) => day.date < from).concat((await sessions.studyDays(userId, timeZone, since))
        .map((day) => ({ date: day.date, minutes: day.studyMinutes, hit: day.streakDay })));
    }
    const today = dayIn(timeZone, now());
    const totals = await sessions.studyTotals(userId);
    return {
      ok: true,
      weeklyMinutes: fillDays(daily, today, days),
      totalMinutes: totals.studyMinutes,
      focusMinutes: totals.focusMinutes,
      roomsJoined: await rooms.countJoinedRooms(userId),
      currentStreak: currentStreak(daily.filter((day) => day.hit).map((day) => day.date), today),
      messagesSent: await discussion.countMessages(userId),
    };
  }

  // Replaces the stored days from the local day of `since` on; null means all of them.
  async function refreshUser(userId: string, since: Date | null, tx: Database) {
    const client = repo.within(tx);
    // Lock first: the reads below must see what an earlier recompute has waited for.
    await client.lockUser(userId);
    const timeZone = await identity.timeZone(userId, tx);
    if (!timeZone) return;
    await client.replaceDays(userId, since, timeZone, await sessions.studyDays(userId, timeZone, since, tx));
  }

  const eventHandlers: EventHandlers = {
    'session.left': ({ userId, payload }: DomainEvent, tx: Database) =>
      refreshUser(userId!, new Date(payload.joinedAt as string), tx),
    'focus.completed': async ({ sessionId, payload }: DomainEvent, tx: Database) => {
      const since = new Date(payload.startedAt as string);
      // Sorted, so two handlers cannot each hold a user the other one needs.
      for (const userId of (await sessions.sessionUserIds(sessionId!, tx)).toSorted())
        await refreshUser(userId, since, tx);
    },
  };

  async function rebuild() {
    const userIds = await identity.userIds();
    for (const userId of userIds) await repo.transaction((_, tx) => refreshUser(userId, null, tx));
    return userIds.length;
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
    eventHandlers,
    rebuild,
    getUserMetrics,
    getUserProfile,
    unlockRoomMilestone,
    getSkillTree,
    getUserFeed,
    getUserAchievements,
  };
}
export type ProgressService = ReturnType<typeof createProgressService>;
