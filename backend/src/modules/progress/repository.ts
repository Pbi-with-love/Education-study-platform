import { transactional, type Pool, type Database } from '../../platform/db.ts';
type Id = { id: string };
type Achievement = { code: string; name: string; description: string; rarity: string; earned_at: Date };

function methods(db: Database) {
  return {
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
    lockUser(userId: string) {
      return db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [userId]);
    },
    async replaceDays(userId: string, since: Date | null, timeZone: string, days: unknown[]) {
      await db.query(
        `DELETE FROM user_daily_metrics WHERE user_id=$1
           AND ($2::timestamptz IS NULL OR metric_date >= ($2::timestamptz AT TIME ZONE $3)::date)`,
        [userId, since, timeZone],
      );
      await db.query(
        `INSERT INTO user_daily_metrics
           (user_id,metric_date,total_study_minutes,focus_minutes,rooms_joined,streak_day_hit)
         SELECT $1,date,"studyMinutes","focusMinutes",rooms,"streakDay" FROM jsonb_to_recordset($2::jsonb)
           AS d(date date,"studyMinutes" int,"focusMinutes" int,rooms int,"streakDay" boolean)`,
        [userId, JSON.stringify(days)],
      );
    },
    daily(userId: string) {
      return db.query<{ date: string; minutes: number; hit: boolean }>(
        `SELECT to_char(metric_date,'YYYY-MM-DD') AS date, total_study_minutes AS minutes, streak_day_hit AS hit
         FROM user_daily_metrics WHERE user_id=$1`,
        [userId],
      );
    },
    skills(userId: string) {
      return db.query<{
        topic_id: string;
        proficiency_score: string;
        confidence_score: string;
        sessions_joined: number;
        total_minutes: number;
      }>(
        `SELECT utp.topic_id,
            utp.proficiency_score, utp.confidence_score,
            utp.sessions_joined, utp.total_minutes
     FROM user_topic_progress utp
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
        actor_user_id: string | null;
      }>(
        `SELECT af.id, af.activity_type, af.entity_type, af.summary, af.metadata, af.created_at,
            af.actor_user_id
     FROM activity_feed af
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
export function createProgressRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type ProgressRepository = ReturnType<typeof createProgressRepository>;
