import type { UserRepository } from '../repositories/userRepository.ts';


export function createUserService({ repo }: { repo: UserRepository }) {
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
      const spResult = await repo.durations(userId);
      weeklyMinutes = spResult.rows.reverse().map((r) => ({
        date: r.date,
        minutes: Number(r.minutes || 0),
      }));
    }

    const totalResult = await repo.total(userId);
    const totalMinutes = Number(totalResult.rows[0]?.total_minutes || 0);

    const stats = (await repo.stats(userId)).rows[0];

    return {
      ok: true,
      weeklyMinutes,
      totalMinutes,
      focusMinutes: focusMinutes || Math.round(totalMinutes * 0.75),
      roomsJoined: Number(stats.rooms_joined || 0),
      currentStreak,
      messagesSent: Number(stats.messages_sent || 0),
    };
  }

  async function getSkillTree(userId: string) {
    const result = await repo.skills(userId);

    return {
      ok: true,
      skills: result.rows.map((r) => ({
        name: r.name,
        category: r.category,
        slug: r.slug,
        proficiencyScore: Number(r.proficiency_score || 0),
        confidenceScore: Number(r.confidence_score || 0),
        sessionsJoined: Number(r.sessions_joined || 0),
        totalMinutes: Number(r.total_minutes || 0),
      })),
    };
  }

  async function getUserFeed(userId: string) {
    const result = await repo.feed(userId);

    return { ok: true, feed: result.rows };
  }

  async function getLastSession(userId: string) {
    const result = await repo.lastSession(userId);

    if (result.rowCount === 0) {
      return { ok: true, room: null };
    }

    const row = result.rows[0];
    return {
      ok: true,
      room: {
        id: row.id,
        title: row.title,
        slug: row.slug,
        description: row.description,
        roomType: row.room_type,
        status: row.status,
        lastJoinedAt: row.last_joined_at,
        hostName: row.host_name,
        topic: row.topic_name,
        activeSessionId: row.active_session_id,
      },
    };
  }

  async function getUserAchievements(userId: string) {
    const result = await repo.achievements(userId);

    return { ok: true, achievements: result.rows };
  }

  return {
    getUserMetrics,
    getSkillTree,
    getUserFeed,
    getLastSession,
    getUserAchievements,
  };
}
export type UserService = ReturnType<typeof createUserService>;
