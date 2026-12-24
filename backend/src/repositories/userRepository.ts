import { transactional, type Database } from '../platform/db.ts';
import type { Pool } from 'pg';
type Achievement = { code: string; name: string; description: string; rarity: string; earned_at: Date };

function methods(db: Database) {
  return {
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
