import { transactional, type Database } from '../db.ts';
import type { Pool } from 'pg';
type Profile = {
  username: string;
  display_name: string;
  bio: string | null;
  headline: string | null;
  avatar_url: string | null;
  level: number;
  reputation_score: string;
};
type Achievement = { code: string; name: string; description: string; rarity: string; earned_at: Date };

function methods(db: Database) {
  return {
    profile(userId: string) {
      return db.query<Profile & { id: string; email: string }>(
        `SELECT u.id, u.email,
            up.username, up.display_name, up.avatar_url, up.bio, up.headline,
            up.level, up.reputation_score
     FROM users u
     LEFT JOIN user_profiles up ON up.user_id = u.id
     WHERE u.id = $1 LIMIT 1`,
        [userId],
      );
    },
    stats(userId: string) {
      return db.query<{ rooms_joined: string; messages_sent: string; achievement_count: string }>(
        `SELECT
       (SELECT COUNT(DISTINCT room_id) FROM room_members WHERE user_id = $1) AS rooms_joined,
       (SELECT COUNT(*) FROM room_messages WHERE sender_user_id = $1 AND deleted_at IS NULL) AS messages_sent,
       (SELECT COUNT(*) FROM user_achievements WHERE user_id = $1) AS achievement_count`,
        [userId],
      );
    },
    profileAchievements(userId: string) {
      return db.query<Achievement>(
        `SELECT a.code, a.name, a.description, a.rarity, ua.earned_at
     FROM user_achievements ua
     JOIN achievements a ON a.id = ua.achievement_id
     WHERE ua.user_id = $1
     ORDER BY ua.earned_at DESC`,
        [userId],
      );
    },
    update(
      displayName: string | null,
      bio: string | null,
      headline: string | null,
      username: string | null,
      userId: string,
    ) {
      return db.query<Profile & { user_id: string }>(
        `UPDATE user_profiles
         SET display_name = COALESCE($1, display_name),
             bio = COALESCE($2, bio),
             headline = COALESCE($3, headline),
             username = COALESCE($4, username),
             updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $5
         RETURNING user_id, username, display_name, bio, headline, avatar_url, level, reputation_score`,
        [displayName, bio, headline, username, userId],
      );
    },
    daily(userId: string) {
      return db.query<{
        date: string;
        minutes: number;
        focus_minutes: number;
        rooms_joined: number;
        streak_day_hit: boolean;
      }>(
        `SELECT to_char(metric_date, 'YYYY-MM-DD') AS date, total_study_minutes AS minutes, focus_minutes, rooms_joined, streak_day_hit
     FROM user_daily_metrics
     WHERE user_id = $1
     ORDER BY metric_date DESC LIMIT 7`,
        [userId],
      );
    },
    durations(userId: string) {
      return db.query<{ date: string; minutes: string }>(
        `SELECT to_char(DATE(joined_at), 'YYYY-MM-DD') AS date,
              ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, NOW()) - joined_at)) / 60)) AS minutes
       FROM session_participants
       WHERE user_id = $1
       GROUP BY DATE(joined_at)
       ORDER BY date DESC LIMIT 7`,
        [userId],
      );
    },
    total(userId: string) {
      return db.query<{ total_minutes: string }>(
        `SELECT COALESCE(ROUND(SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, NOW()) - joined_at)) / 60)), 0) AS total_minutes
     FROM session_participants WHERE user_id = $1`,
        [userId],
      );
    },
    rooms(userId: string) {
      return db.query<{ count: string }>(
        `SELECT COUNT(DISTINCT room_id) AS count FROM room_members WHERE user_id = $1`,
        [userId],
      );
    },
    skills(userId: string) {
      return db.query<{
        name: string;
        category: string;
        slug: string;
        proficiency_score: string;
        confidence_score: string;
        sessions_joined: number;
        total_minutes: number;
      }>(
        `SELECT t.name, t.category, t.slug,
            utp.proficiency_score, utp.confidence_score,
            utp.sessions_joined, utp.total_minutes
     FROM user_topic_progress utp
     JOIN topics t ON t.id = utp.topic_id
     WHERE utp.user_id = $1
     ORDER BY utp.proficiency_score DESC`,
        [userId],
      );
    },
    feed(userId: string) {
      return db.query<{
        id: string;
        activity_type: string;
        entity_type: string;
        summary: string;
        metadata: unknown;
        created_at: Date;
        actor_name: string | null;
        actor_avatar: string | null;
      }>(
        `SELECT af.id, af.activity_type, af.entity_type, af.summary, af.metadata, af.created_at,
            up.display_name AS actor_name, up.avatar_url AS actor_avatar
     FROM activity_feed af
     LEFT JOIN user_profiles up ON up.user_id = af.actor_user_id
     WHERE af.user_id = $1
     ORDER BY af.created_at DESC LIMIT 20`,
        [userId],
      );
    },
    lastSession(userId: string) {
      return db.query<{
        id: string;
        title: string;
        slug: string;
        description: string | null;
        room_type: string;
        status: string;
        last_joined_at: Date;
        host_name: string | null;
        topic_name: string | null;
        active_session_id: string | null;
      }>(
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
    },
    achievements(userId: string) {
      return db.query<Achievement & { icon_name: string | null }>(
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
    },
  };
}
export function createUserRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type UserRepository = ReturnType<typeof createUserRepository>;
