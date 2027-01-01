import { transactional, type Pool, type Database } from '../../../platform/db.ts';
import type { StudyPlan, UnlockedAchievement } from '@nexus/contracts';
import { ACHIEVEMENTS } from '../policies/achievements.ts';
import { DESK_SLOTS } from '../policies/desk.ts';
type Rule = typeof ACHIEVEMENTS[number];
export type Topic = { id: string; seconds: number; sessions: number; last: string };
export type FeedSession = { id: string; room: string; title: string; study: number; focus: number; last: string };
type Achievement = { code: string; name: string; description: string; rarity: string; earned_at: Date };

export type ShareRow = {
  code: string; user_id: string; show_name: boolean; badge_codes: string[];
  study_minutes: number | null; focus_minutes: number | null; streak_days: number | null; created_at: Date;
};

function methods(db: Database) {
  return {
    async sharedActivity(type: 'session_studied' | 'achievement_earned',
      people: {userId: string; since: string}[], before: {at: string; id: string} | null, limit: number,
      only?: {roomIds: string[]; notSessionIds: string[]}) {
      return (await db.query<{userId: string; id: string; at: string; roomId: string; studyMinutes: number;
        focusMinutes: number; code: string; name: string; rarity: string}>(`
        SELECT p."userId",x.* FROM jsonb_to_recordset($1) p("userId" uuid,since timestamptz)
        CROSS JOIN LATERAL (
          SELECT key.id,to_char(f.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at,
            f.metadata->>'roomId' AS "roomId",(f.metadata->>'studyMinutes')::int AS "studyMinutes",
            (f.metadata->>'focusMinutes')::int AS "focusMinutes",a.code,a.name,a.rarity
          FROM activity_feed f LEFT JOIN achievements a ON f.activity_type='achievement_earned' AND a.id=f.entity_id
          CROSS JOIN LATERAL (SELECT CASE WHEN f.activity_type='session_studied'
            THEN md5(concat_ws(':','sessions',f.user_id,f.entity_id))
            ELSE md5(concat_ws(':','achievements',f.user_id,a.code)) END COLLATE "C" AS id) key
          WHERE f.user_id=p."userId" AND f.activity_type=$5 AND f.created_at>=p.since
            AND (a.id IS NOT NULL OR (f.activity_type='session_studied' AND f.entity_id IS NOT NULL
              AND f.metadata->>'roomId'=ANY($6::text[]) AND NOT f.entity_id=ANY($7::uuid[])))
            AND ($2::timestamptz IS NULL OR (f.created_at,key.id)<($2,$3))
          ORDER BY f.created_at DESC,key.id DESC LIMIT $4
        ) x ORDER BY x.at DESC,x.id DESC LIMIT $4`,
        [JSON.stringify(people),before?.at,before?.id,limit,type,only?.roomIds ?? [],only?.notSessionIds ?? []])).rows;
    },
    addGroupFocus(cycleId: string, groupId: string, startedAt: string, endedAt: string, seconds: number) {
      return db.query(
        `INSERT INTO group_focus(cycle_id,group_id,started_at,ended_at,seconds) VALUES($1,$2,$3,$4,$5)
         ON CONFLICT DO NOTHING`, [cycleId, groupId, startedAt, endedAt, seconds]);
    },
    groupFocus(groupId: string, from: Date, to: Date) {
      return db.query<{ startedAt: Date; endedAt: Date; seconds: number }>(
        `SELECT started_at AS "startedAt",ended_at AS "endedAt",seconds FROM group_focus
         WHERE group_id=$1 AND ended_at BETWEEN $2 AND $3`, [groupId, from, to]);
    },
    addGroupWeeks(groupId: string, weeks: string[]) {
      return db.query(
        'INSERT INTO group_weeks(group_id,week_start) SELECT $1,w FROM unnest($2::date[]) w ON CONFLICT DO NOTHING',
        [groupId, weeks]);
    },
    async groupWeeks(groupId: string) {
      return (await db.query<{ week: string }>(
        "SELECT to_char(week_start,'YYYY-MM-DD') AS week FROM group_weeks WHERE group_id=$1", [groupId])).rows.map(row => row.week);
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
    async award(userId: string, rules: readonly Rule[]) {
      if (!rules.length) return [];
      // Populate missing definitions in one fixed order across users and transactions.
      // A concurrent insert can win while we wait. Read its id in a new statement.
      await db.query(
        `INSERT INTO achievements(code,name,description,rarity,condition_type,condition_value)
         SELECT code,name,description,rarity,"conditionType","conditionValue"
         FROM jsonb_to_recordset($1::jsonb) AS r(code text,name text,description text,rarity text,
           "conditionType" text,"conditionValue" int)
         ORDER BY code ON CONFLICT (code) DO NOTHING`, [JSON.stringify(ACHIEVEMENTS)],
      );
      return (await db.query<UnlockedAchievement>(
        `WITH earned AS (
           INSERT INTO user_achievements(user_id,achievement_id,earned_at)
           SELECT $1,id,clock_timestamp() FROM achievements WHERE code=ANY($2)
           ON CONFLICT (user_id,achievement_id) DO NOTHING RETURNING achievement_id
         )
         SELECT code,name,description,rarity FROM earned JOIN achievements ON id=achievement_id`,
        [userId, rules.map(r => r.code)],
      )).rows;
    },
    async replaceTopics(userId: string, topics: Topic[]) {
      await db.query('DELETE FROM user_topic_progress WHERE user_id=$1', [userId]);
      if (topics.length) await db.query(
        `INSERT INTO user_topic_progress(user_id,topic_id,total_minutes,sessions_joined,last_studied_at)
         SELECT $1,id,round(seconds/60),sessions,last FROM jsonb_to_recordset($2::jsonb)
           AS t(id uuid,seconds numeric,sessions int,last timestamptz)`, [userId, JSON.stringify(topics)],
      );
    },
    writeFeed(userId: string, since: Date | null, sessions: FeedSession[]) {
      return db.query(
        `INSERT INTO activity_feed(user_id,actor_user_id,activity_type,entity_type,entity_id,source_key,
           summary,metadata,created_at)
         SELECT $1::uuid,$1::uuid,'session_studied','session',id,'session:'||id,
           'Studied '||study||' min in '||title,
           jsonb_build_object('roomId',room,'studyMinutes',study,'focusMinutes',focus),last
         FROM jsonb_to_recordset($3::jsonb) AS s(id uuid,room uuid,title text,study int,focus int,last timestamptz)
         UNION ALL
         SELECT $1,$1,'achievement_earned','achievement',a.id,'achievement:'||a.code,
           'Earned "'||a.name||'"',jsonb_build_object('code',a.code,'rarity',a.rarity),u.earned_at
         FROM user_achievements u JOIN achievements a ON a.id=u.achievement_id
         WHERE u.user_id=$1 AND ($2::timestamptz IS NULL OR u.earned_at >= $2)
         ON CONFLICT (user_id,source_key) DO UPDATE SET
           summary=excluded.summary,metadata=excluded.metadata,created_at=excluded.created_at,
           actor_user_id=excluded.actor_user_id,entity_id=excluded.entity_id`,
        [userId, since, JSON.stringify(sessions)],
      );
    },
    async studyPlan(userId: string): Promise<StudyPlan | undefined> {
      const { rows } = await db.query<StudyPlan>(
        'SELECT version::double precision AS version, items, current_id AS "currentId" FROM study_plans WHERE user_id=$1',
        [userId]);
      return rows[0];
    },
    async saveStudyPlan(userId: string, plan: StudyPlan) {
      // Only version zero can create a row. Later writes compare and replace it in one statement.
      const result = await db.query(
        plan.version === 0
          ? `INSERT INTO study_plans(user_id,version,items,current_id) VALUES($1,$2::bigint+1,$3,$4)
             ON CONFLICT (user_id) DO NOTHING`
          : `UPDATE study_plans SET version=version+1,items=$3,current_id=$4
             WHERE user_id=$1 AND version=$2 AND version<9007199254740991`,
        [userId, plan.version, JSON.stringify(plan.items), plan.currentId],
      );
      return result.rowCount === 1;
    },
    async ownData(userId: string) {
      const rows = async (sql: string) => (await db.query(sql, [userId])).rows;
      const studyPlan = await this.studyPlan(userId);
      return {
        ...(studyPlan && { studyPlan }),
        dailyMetrics: await rows(`SELECT to_char(metric_date,'YYYY-MM-DD') AS date,total_study_minutes AS "studyMinutes",
          focus_minutes AS "focusMinutes",rooms_joined AS "roomsJoined",streak_day_hit AS "streakDay"
          FROM user_daily_metrics WHERE user_id=$1 ORDER BY metric_date`),
        topicProgress: await rows(`SELECT topic_id AS "topicId",total_minutes AS "totalMinutes",
          sessions_joined AS "sessionsJoined",proficiency_score AS "proficiencyScore",confidence_score AS "confidenceScore",
          last_studied_at AS "lastStudiedAt" FROM user_topic_progress WHERE user_id=$1 ORDER BY topic_id`),
        achievements: await rows(`SELECT a.code,a.name,u.earned_at AS "earnedAt" FROM user_achievements u
          JOIN achievements a ON a.id=u.achievement_id WHERE u.user_id=$1 ORDER BY u.earned_at,a.code`),
        feed: await rows(`SELECT activity_type AS "activityType",summary,metadata,created_at AS "createdAt"
          FROM activity_feed WHERE user_id=$1 ORDER BY created_at,id`),
        desk: await (async () => {
          const desk = await this.desk(userId);
          return { slots: desk.slots, isVisible: desk.isVisible, surprisesOn: desk.surprisesOn,
            draws: await rows(`SELECT to_char(day,'YYYY-MM-DD') AS day,item_key AS "itemKey",created_at AS "createdAt"
              FROM surprise_draws WHERE user_id=$1 ORDER BY day`) };
        })(),
        shares: await rows(`SELECT code,show_name AS "showName",badge_codes AS badges,study_minutes AS "studyMinutes",
          focus_minutes AS "focusMinutes",streak_days AS "streakDays",created_at AS "createdAt"
          FROM share_links WHERE user_id=$1 ORDER BY created_at,code`),
      };
    },
    // No row means the defaults.
    async desk(userId: string) {
      const row = (await db.query<{ slots: (string | null)[]; isVisible: boolean; surprisesOn: boolean }>(
        'SELECT slots,is_visible AS "isVisible",surprises_on AS "surprisesOn" FROM desks WHERE user_id=$1',
        [userId])).rows[0];
      return row ?? { slots: Array<string | null>(DESK_SLOTS).fill(null), isVisible: false, surprisesOn: true };
    },
    saveDesk(userId: string, changes: { slots?: (string | null)[]; isVisible?: boolean; surprisesOn?: boolean }) {
      return db.query(
        `INSERT INTO desks(user_id,slots,is_visible,surprises_on)
         VALUES($1,COALESCE($2::text[],array_fill(NULL::text,ARRAY[6])),COALESCE($3,false),COALESCE($4,true))
         ON CONFLICT (user_id) DO UPDATE SET slots=COALESCE($2::text[],desks.slots),
           is_visible=COALESCE($3,desks.is_visible),surprises_on=COALESCE($4,desks.surprises_on)`,
        [userId, changes.slots, changes.isVisible, changes.surprisesOn]);
    },
    async found(userId: string) {
      return (await db.query<{ key: string; at: Date }>(
        `SELECT item_key AS key,created_at AS at FROM surprise_draws WHERE user_id=$1 AND item_key IS NOT NULL
         ORDER BY created_at DESC,day DESC`, [userId])).rows;
    },
    async mayDraw(userId: string, day: string) {
      return (await db.query(
        `SELECT 1 FROM user_daily_metrics m WHERE m.user_id=$1 AND m.metric_date=$2 AND m.streak_day_hit
           AND NOT EXISTS(SELECT 1 FROM surprise_draws WHERE user_id=$1 AND day=$2)
           AND NOT EXISTS(SELECT 1 FROM desks WHERE user_id=$1 AND NOT surprises_on)`, [userId, day])).rows.length > 0;
    },
    addDraw(userId: string, day: string, itemKey: string | null) {
      return db.query('INSERT INTO surprise_draws(user_id,day,item_key) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [userId, day, itemKey]);
    },
    shares(userId: string) {
      return db.query<ShareRow>('SELECT * FROM share_links WHERE user_id=$1 ORDER BY created_at DESC', [userId]);
    },
    share(code: string) {
      return db.query<ShareRow>('SELECT * FROM share_links WHERE code=$1', [code]);
    },
    async countShares(userId: string) {
      return (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM share_links WHERE user_id=$1', [userId]))
        .rows[0].n;
    },
    async insertShare(row: Omit<ShareRow, 'created_at'>) {
      return (await db.query<ShareRow>(
        `INSERT INTO share_links(code,user_id,show_name,badge_codes,study_minutes,focus_minutes,streak_days)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [row.code, row.user_id, row.show_name, row.badge_codes, row.study_minutes, row.focus_minutes,
          row.streak_days],
      )).rows[0];
    },
    deleteShare(userId: string, code: string) {
      return db.query('DELETE FROM share_links WHERE user_id=$1 AND code=$2', [userId, code]);
    },
    badges(codes: string[]) {
      return db.query<{ code: string; name: string; description: string; rarity: string }>(
        'SELECT code,name,description,rarity FROM achievements WHERE code=ANY($1)', [codes]);
    },
    lockGroup(sortedIds: string[]) {
      return db.query('SELECT pg_advisory_xact_lock(hashtextextended(id, 0)) FROM unnest($1::text[]) id', [sortedIds]);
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
     WHERE utp.user_id = $1`,
        [userId],
      );
    },
    feed(userId: string) {
      return db.query<{
        id: string;
        activity_type: string;
        entity_type: string;
        entity_id: string | null;
        summary: string;
        metadata: unknown;
        created_at: Date;
        actor_user_id: string | null;
      }>(
        `SELECT af.id, af.activity_type, af.entity_type, af.entity_id, af.summary, af.metadata, af.created_at,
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
