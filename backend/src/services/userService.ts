import type { UserRepository } from '../repositories/userRepository.ts';
import { HttpError } from '../lib/httpError.ts';

export function createUserService({ repo }: { repo: UserRepository }) {
  async function getUserProfile(userId: string) {
    const userResult = await repo.profile(userId);

    if (userResult.rowCount === 0) {
      throw new HttpError('User not found.', 404);
    }

    const row = userResult.rows[0];

    const statsResult = await repo.stats(userId);

    const stats = statsResult.rows[0];

    const achievementsResult = await repo.profileAchievements(userId);

    return {
      ok: true,
      user: {
        id: row.id,
        email: row.email,
        username: row.username,
        displayName: row.display_name,
        avatarUrl: row.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${row.id}`,
        bio: row.bio,
        headline: row.headline,
        level: row.level || 1,
        reputationScore: row.reputation_score || 0,
      },
      stats: {
        roomsJoined: Number(stats.rooms_joined || 0),
        messagesSent: Number(stats.messages_sent || 0),
        achievementCount: Number(stats.achievement_count || 0),
      },
      achievements: achievementsResult.rows,
    };
  }

  async function updateUserProfile(
    userId: string,
    {
      displayName,
      bio,
      headline,
      username,
    }: { displayName?: string; bio?: string; headline?: string; username?: string },
  ) {
    const update = (client: Omit<UserRepository, 'transaction'>) =>
      client.update(displayName || null, bio || null, headline || null, username || null, userId);

    let result;
    try {
      result = username === undefined ? await update(repo) : await repo.transaction(update);
    } catch (error) {
      if (username !== undefined && (error as { code?: string }).code === '23505')
        throw new HttpError('Username is already taken.', 409);
      throw error;
    }
    if (result.rowCount === 0) {
      throw new HttpError('User not found.', 404);
    }

    const row = result.rows[0];
    return {
      ok: true,
      user: {
        userId: row.user_id,
        username: row.username,
        displayName: row.display_name,
        bio: row.bio,
        headline: row.headline,
        avatarUrl: row.avatar_url,
        level: row.level,
        reputationScore: row.reputation_score,
      },
    };
  }

  async function getUserMetrics(userId: string) {
    const dailyResult = await repo.daily(userId);

    let weeklyMinutes = [];
    let focusMinutes = 0;
    let currentStreak = 0;

    if (dailyResult.rows.length > 0) {
      weeklyMinutes = dailyResult.rows.reverse().map((r) => ({
        date: r.date,
        minutes: Number(r.minutes || 0),
      }));
      focusMinutes = dailyResult.rows.reduce((sum, r) => sum + Number(r.focus_minutes || 0), 0);
      const sorted = [...dailyResult.rows].sort((a, b) => b.date.getTime() - a.date.getTime());
      for (const r of sorted) {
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

    const roomsResult = await repo.rooms(userId);
    const roomsJoined = Number(roomsResult.rows[0]?.count || 0);

    return {
      ok: true,
      weeklyMinutes,
      totalMinutes,
      focusMinutes: focusMinutes || Math.round(totalMinutes * 0.75),
      roomsJoined,
      currentStreak,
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
    getUserProfile,
    updateUserProfile,
    getUserMetrics,
    getSkillTree,
    getUserFeed,
    getLastSession,
    getUserAchievements,
  };
}
export type UserService = ReturnType<typeof createUserService>;
