import type { ActivityKind, Sharing } from '@nexus/contracts';
import { transactional, type Database, type Pool } from '../../../platform/db.ts';
import type { Before, Suggestion } from '../policies/policy.ts';

export type List = 'following' | 'followers' | 'removed';
const utc = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`;

function methods(db: Database) {
  async function sharing(id: string) {
    return (await db.query<{kind: ActivityKind; since: Date}>(
      'SELECT kind,since FROM activity_sharing WHERE user_id=$1 ORDER BY kind', [id])).rows;
  }
  return {
    sharing,
    async save(id: string, changes: Partial<Sharing>) {
      const entries = Object.entries(changes);
      await db.query('DELETE FROM activity_sharing WHERE user_id=$1 AND kind=ANY($2)',
        [id, entries.filter(([,on]) => !on).map(([kind]) => kind)]);
      await db.query(`INSERT INTO activity_sharing(user_id,kind)
        SELECT $1,unnest($2::varchar[]) ON CONFLICT DO NOTHING`,
        [id, entries.filter(([,on]) => on).map(([kind]) => kind)]);
    },
    lock(id: string) {
      // Serialize changes to one follower's quota independently of progress locks.
      return db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 42))', [id]);
    },
    async relationship(me: string, target: string) {
      return (await db.query<{active: boolean; removed: boolean; shares: boolean}>(`
        SELECT EXISTS(SELECT 1 FROM user_follows WHERE follower_user_id=$1 AND followed_user_id=$2
          AND removed_at IS NULL) AS active,
          EXISTS(SELECT 1 FROM user_follows WHERE follower_user_id=$1 AND followed_user_id=$2
          AND removed_at IS NOT NULL) AS removed,
          EXISTS(SELECT 1 FROM activity_sharing WHERE user_id=$2) AS shares`, [me,target])).rows[0];
    },
    async full(id: string) {
      return (await db.query<{full: boolean}>(`SELECT count(*)>=500 AS full FROM user_follows
        WHERE follower_user_id=$1 AND removed_at IS NULL`, [id])).rows[0].full;
    },
    follow(a: string, b: string) {
      return db.query(`INSERT INTO user_follows(follower_user_id,followed_user_id)
        VALUES($1,$2) ON CONFLICT DO NOTHING`, [a,b]);
    },
    remove(a: string, b: string) {
      return db.query(`INSERT INTO user_follows(follower_user_id,followed_user_id,removed_at)
        VALUES($1,$2,clock_timestamp()) ON CONFLICT(follower_user_id,followed_user_id)
        DO UPDATE SET removed_at=excluded.removed_at WHERE user_follows.removed_at IS NULL`, [a,b]);
    },
    clear(a: string, b: string, removed: boolean) {
      return db.query(`DELETE FROM user_follows WHERE follower_user_id=$1 AND followed_user_id=$2
        AND (removed_at IS NOT NULL)=$3`, [a,b,removed]);
    },
    // Everybody followed by one of these who follows them back.
    async mutual(ids: string[]) {
      return (await db.query<{id: string}>(`
        SELECT DISTINCT f.followed_user_id AS id FROM user_follows f
        JOIN user_follows b ON b.follower_user_id=f.followed_user_id AND b.followed_user_id=f.follower_user_id
          AND b.removed_at IS NULL
        WHERE f.follower_user_id=ANY($1) AND f.removed_at IS NULL`, [ids])).rows.map(row => row.id);
    },
    async edges(id: string) {
      return (await db.query<{id: string; outgoing: boolean}>(`
        SELECT followed_user_id AS id,true AS outgoing FROM user_follows
          WHERE follower_user_id=$1 AND removed_at IS NULL
        UNION ALL SELECT follower_user_id,false FROM user_follows
          WHERE followed_user_id=$1 AND removed_at IS NULL`, [id])).rows;
    },
    async list(id: string, list: List, before: Before, hidden: string[]) {
      const [owner,other] = list === 'following' ? ['follower_user_id','followed_user_id'] :
        ['followed_user_id','follower_user_id'];
      const time = list === 'removed' ? 'removed_at' : 'created_at';
      return (await db.query<{userId: string; id: string; at: string}>(`
        SELECT ${other} AS "userId",replace(${other}::text,'-','') AS id,
          to_char(${time} AT TIME ZONE 'UTC',${utc}) AS at
        FROM user_follows WHERE ${owner}=$1 AND (removed_at IS NOT NULL)=$2
          AND NOT ${other}=ANY($3) AND ($4::timestamptz IS NULL OR (${time},${other})<($4,$5::uuid))
        ORDER BY ${time} DESC,${other} DESC LIMIT 21`, [id,list==='removed',hidden,before?.at,before?.id])).rows;
    },
    async setRanking(id: string, on: boolean) {
      if (on) await db.query('INSERT INTO friend_ranking(user_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
      else await db.query('DELETE FROM friend_ranking WHERE user_id=$1',[id]);
    },
    async rankingPeople(id: string) {
      return (await db.query<{userId: string; since: string}>(`
        WITH me AS (SELECT user_id,since FROM friend_ranking WHERE user_id=$1)
        SELECT user_id AS "userId",since::text FROM me
        UNION ALL
        SELECT r.user_id,r.since::text FROM me
        JOIN user_follows f ON f.follower_user_id=me.user_id AND f.removed_at IS NULL
        JOIN user_follows b ON b.follower_user_id=f.followed_user_id AND b.followed_user_id=me.user_id
          AND b.removed_at IS NULL
        JOIN friend_ranking r ON r.user_id=f.followed_user_id`,[id])).rows;
    },
    async sharedBy(id: string) {
      // Preserve the exact microsecond boundary when passing it to the source queries.
      return (await db.query<{userId: string; kind: ActivityKind; since: string}>(`
        SELECT s.user_id AS "userId",s.kind,s.since::text AS since
        FROM user_follows f JOIN activity_sharing s ON s.user_id=f.followed_user_id
        WHERE f.follower_user_id=$1 AND f.removed_at IS NULL`, [id])).rows;
    },
    async lockList(id: string, create: boolean) {
      if (create) await db.query(`INSERT INTO buddy_lists(user_id,next_at) VALUES($1,clock_timestamp())
        ON CONFLICT DO NOTHING`,[id]);
      await db.query('SELECT user_id FROM buddy_lists WHERE user_id=$1 FOR UPDATE',[id]);
      return (await db.query<{nextAt: Date | null; due: boolean; stamp: string; date: string}>(`
        WITH stamp AS (SELECT clock_timestamp() AS t)
        SELECT next_at AS "nextAt",next_at<=t AS due,t::text AS stamp,
          (t AT TIME ZONE 'UTC')::date::text AS date
        FROM stamp LEFT JOIN buddy_lists ON user_id=$1`,[id])).rows[0];
    },
    async saved(id: string) {
      return (await db.query<Suggestion & {madeAt: string}>(`
        SELECT suggested_user_id AS "userId",topic_ids AS "topicIds",study_level AS level,
          day_part AS "dayPart",made_at::text AS "madeAt" FROM buddy_suggestions
        WHERE user_id=$1 AND dismissed_at IS NULL ORDER BY position`,[id])).rows;
    },
    async excluded(id: string, only: string[] | null) {
      const {rows} = await db.query<{id: string}>(`
        SELECT followed_user_id AS id FROM user_follows WHERE follower_user_id=$1
          AND ($2::uuid[] IS NULL OR followed_user_id=ANY($2))
        UNION SELECT follower_user_id FROM user_follows WHERE followed_user_id=$1 AND removed_at IS NOT NULL
          AND ($2 IS NULL OR follower_user_id=ANY($2))
        UNION SELECT suggested_user_id FROM buddy_suggestions WHERE user_id=$1 AND dismissed_at IS NOT NULL
          AND $2 IS NULL`,[id,only]);
      return rows.map(row=>row.id);
    },
    async sharingAmong(ids: string[]) {
      const {rows} = await db.query<{id: string}>(
        'SELECT DISTINCT user_id AS id FROM activity_sharing WHERE user_id=ANY($1)',[ids]);
      return new Set(rows.map(row=>row.id));
    },
    async replace(id: string, items: Suggestion[], madeAt: string) {
      await db.query('DELETE FROM buddy_suggestions WHERE user_id=$1 AND dismissed_at IS NULL',[id]);
      if (items.length) await db.query(`
        INSERT INTO buddy_suggestions(user_id,suggested_user_id,topic_ids,study_level,day_part,made_at,position)
        SELECT $1,"userId","topicIds",level,"dayPart",$2,position FROM jsonb_to_recordset($3)
          AS s("userId" uuid,"topicIds" uuid[],level text,"dayPart" text,position smallint)`,
      [id,madeAt,JSON.stringify(items.map((item,position)=>({...item,position})))]);
    },
    async schedule(id: string, stamp: string, days: number) {
      return (await db.query<{next: Date}>(`UPDATE buddy_lists SET next_at=$2::timestamptz+$3*interval '24 hours'
        WHERE user_id=$1 RETURNING next_at AS next`,[id,stamp,days])).rows[0].next;
    },
    async dismiss(id: string, target: string) {
      await db.query(`UPDATE buddy_suggestions SET dismissed_at=clock_timestamp(),topic_ids='{}',
        study_level=NULL,day_part=NULL WHERE user_id=$1 AND suggested_user_id=$2 AND dismissed_at IS NULL`,
      [id,target]);
    },
    async exportData(id: string, since: Date | null) {
      const dates = (await db.query<{following: Date[]; removed: Date[]; ranking: Date | null}>(`
        SELECT (SELECT since FROM friend_ranking WHERE user_id=$1) AS ranking,
          ARRAY(SELECT created_at FROM user_follows WHERE follower_user_id=$1 AND removed_at IS NULL
          ORDER BY created_at) AS following,
          ARRAY(SELECT removed_at FROM user_follows WHERE followed_user_id=$1 AND removed_at IS NOT NULL
          ORDER BY removed_at) AS removed`, [id])).rows[0];
      const {rows} = await db.query<{at: Date}>(`SELECT dismissed_at AS at FROM buddy_suggestions
        WHERE user_id=$1 AND dismissed_at IS NOT NULL ORDER BY dismissed_at`,[id]);
      return { sharing: await sharing(id), ...dates, suggestions: {since,dismissed:rows.map(row=>row.at)} };
    },
  };
}

export const createRepository = (pool: Pool) => transactional(pool, methods);
export type Repository = ReturnType<typeof createRepository>;
export const exportSocial = (id: string, tx: Database, since: Date | null) => methods(tx).exportData(id,since);
