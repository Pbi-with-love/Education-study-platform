import { pool, query } from '../db.js';

export async function getUserProfile(userId) {
  const userResult = await query(
    `SELECT u.id, u.email,
            up.username, up.display_name, up.avatar_url, up.bio, up.headline,
            up.level, up.reputation_score
     FROM users u
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE u.id = $1 LIMIT 1`,
    [userId],
  );

  if (userResult.rowCount === 0) {
    const err = new Error('User not found.');
    err.status = 404;
    throw err;
  }

  const row = userResult.rows[0];

  const statsResult = await query(
    `SELECT
       (SELECT COUNT(DISTINCT room_id) FROM room_members WHERE user_id = $1) AS rooms_joined,
       (SELECT COUNT(*) FROM room_messages WHERE sender_user_id = $1 AND deleted_at IS NULL) AS messages_sent,
       (SELECT COUNT(*) FROM user_achievements WHERE user_id = $1) AS achievement_count`,
    [userId],
  );

  const stats = statsResult.rows[0];

  const achievementsResult = await query(
    `SELECT a.code, a.name, a.description, a.rarity, ua.earned_at
     FROM user_achievements ua
     JOIN achievements a ON a.id = ua.achievement_id
     WHERE ua.user_id = $1
     ORDER BY ua.earned_at DESC`,
    [userId],
  );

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

export async function updateUserProfile(userId, { displayName, bio, headline, username }) {
  // If username is changing, use a transaction to guard unique constraint
  if (username !== undefined) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE user_profiles
         SET display_name = COALESCE($1, display_name),
             bio = COALESCE($2, bio),
             headline = COALESCE($3, headline),
             username = COALESCE($4, username),
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $5
         RETURNING user_id, username, display_name, bio, headline, avatar_url, level, reputation_score`,
        [displayName || null, bio || null, headline || null, username || null, userId],
      );
      await client.query('COMMIT');
      if (result.rowCount === 0) {
        const err = new Error('User not found.');
        err.status = 404;
        throw err;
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
    } catch (error) {
      await client.query('ROLLBACK');
      if (error.code === '23505') {
        const err = new Error('Username is already taken.');
        err.status = 409;
        throw err;
      }
      throw error;
    } finally {
      client.release();
    }
  }

  // No username change — simple update
  const result = await query(
    `UPDATE user_profiles
     SET display_name = COALESCE($1, display_name),
         bio = COALESCE($2, bio),
         headline = COALESCE($3, headline),
         username = COALESCE($4, username),
         updated_at = CURRENT_TIMESTAMP
     WHERE user_id = $5
     RETURNING user_id, username, display_name, bio, headline, avatar_url, level, reputation_score`,
    [displayName || null, bio || null, headline || null, null, userId],
  );

  if (result.rowCount === 0) {
    const err = new Error('User not found.');
    err.status = 404;
    throw err;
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

export async function getUserMetrics(userId) {
  const dailyResult = await query(
    `SELECT date, total_study_minutes AS minutes, focus_minutes, rooms_joined, streak_day_hit
     FROM user_daily_metrics
     WHERE user_id = $1
     ORDER BY date DESC LIMIT 7`,
    [userId],
  );

  let weeklyMinutes = [];
  let focusMinutes = 0;
  let currentStreak = 0;

  if (dailyResult.rowCount > 0) {
    weeklyMinutes = dailyResult.rows.reverse().map((r) => ({
      date: r.date,
      minutes: Number(r.minutes || 0),
    }));
    focusMinutes = dailyResult.rows.reduce((sum, r) => sum + Number(r.focus_minutes || 0), 0);
    const sorted = [...dailyResult.rows].sort((a, b) => new Date(b.date) - new Date(a.date));
    for (const r of sorted) {
      if (r.streak_day_hit) currentStreak++;
      else break;
    }
  } else {
    const spResult = await query(
      `SELECT DATE(joined_at) AS date,
              ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, NOW()) - joined_at)) / 60)) AS minutes
       FROM session_participants
       WHERE user_id = $1
       GROUP BY DATE(joined_at)
       ORDER BY date DESC LIMIT 7`,
      [userId],
    );
    weeklyMinutes = spResult.rows.reverse().map((r) => ({
      date: r.date,
      minutes: Number(r.minutes || 0),
    }));
  }

  const totalResult = await query(
    `SELECT COALESCE(ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, NOW()) - joined_at)) / 60)), 0) AS total_minutes
     FROM session_participants WHERE user_id = $1`,
    [userId],
  );
  const totalMinutes = Number(totalResult.rows[0]?.total_minutes || 0);

  const roomsResult = await query(
    `SELECT COUNT(DISTINCT room_id) AS count FROM room_members WHERE user_id = $1`,
    [userId],
  );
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

export async function getSkillTree(userId) {
  const result = await query(
    `SELECT t.name, t.category, t.slug,
            utp.proficiency_score, utp.confidence_score,
            utp.sessions_joined, utp.total_minutes
     FROM user_topic_progress utp
     JOIN topics t ON t.id = utp.topic_id
     WHERE utp.user_id = $1
     ORDER BY utp.proficiency_score DESC`,
    [userId],
  );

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

export async function getUserFeed(userId) {
  const result = await query(
    `SELECT af.id, af.activity_type, af.entity_type, af.summary, af.metadata, af.created_at,
            up.display_name AS actor_name, up.avatar_url AS actor_avatar
     FROM activity_feed af
     LEFT JOIN user_profiles up ON up.user_id = af.actor_user_id
     WHERE af.user_id = $1
     ORDER BY af.created_at DESC LIMIT 20`,
    [userId],
  );

  return { ok: true, feed: result.rows };
}

export async function getLastSession(userId) {
  const result = await query(
    `
      SELECT
        sr.id,
        sr.title,
        sr.slug,
        sr.description,
        sr.room_type,
        sr.status,
        rm.last_joined_at,
        up.display_name AS host_name,
        t.name AS topic_name,
        rs.id AS active_session_id
      FROM room_members rm
      JOIN study_rooms sr ON sr.id = rm.room_id
      LEFT JOIN user_profiles up ON up.user_id = sr.host_user_id
      LEFT JOIN room_topics rt ON rt.room_id = sr.id AND rt.is_primary = true
      LEFT JOIN topics t ON t.id = rt.topic_id
      LEFT JOIN LATERAL (
        SELECT id FROM room_sessions
        WHERE room_id = sr.id AND ended_at IS NULL
        ORDER BY started_at DESC LIMIT 1
      ) rs ON true
      WHERE rm.user_id = $1
        AND sr.status = 'active'
      ORDER BY rm.last_joined_at DESC
      LIMIT 1
    `,
    [userId],
  );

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

export async function getUserAchievements(userId) {
  const result = await query(
    `
      SELECT
        a.code,
        a.name,
        a.description,
        a.icon_name,
        a.rarity,
        ua.earned_at
      FROM user_achievements ua
      JOIN achievements a ON a.id = ua.achievement_id
      WHERE ua.user_id = $1
      ORDER BY ua.earned_at DESC
    `,
    [userId],
  );

  return { ok: true, achievements: result.rows };
}
