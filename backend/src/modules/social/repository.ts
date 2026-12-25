import type { ActivityKind, Sharing } from '@nexus/contracts';
import { transactional, type Database, type Pool } from '../../platform/db.ts';
import type { Before } from './policy.ts';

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
    async edges(id: string, removed = false) {
      return (await db.query<{id: string; outgoing: boolean}>(`
        SELECT followed_user_id AS id,true AS outgoing FROM user_follows
          WHERE follower_user_id=$1 AND removed_at IS NULL AND NOT $2
        UNION ALL SELECT follower_user_id,false FROM user_follows
          WHERE followed_user_id=$1 AND (removed_at IS NOT NULL)=$2`, [id,removed])).rows;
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
    async sharedBy(id: string) {
      // Preserve the exact microsecond boundary when passing it to the source queries.
      return (await db.query<{userId: string; kind: ActivityKind; since: string}>(`
        SELECT s.user_id AS "userId",s.kind,s.since::text AS since
        FROM user_follows f JOIN activity_sharing s ON s.user_id=f.followed_user_id
        WHERE f.follower_user_id=$1 AND f.removed_at IS NULL`, [id])).rows;
    },
    async exportData(id: string) {
      const dates = (await db.query<{following: Date[]; removed: Date[]}>(`
        SELECT ARRAY(SELECT created_at FROM user_follows WHERE follower_user_id=$1 AND removed_at IS NULL
          ORDER BY created_at) AS following,
          ARRAY(SELECT removed_at FROM user_follows WHERE followed_user_id=$1 AND removed_at IS NOT NULL
          ORDER BY removed_at) AS removed`, [id])).rows[0];
      return { sharing: await sharing(id), ...dates };
    },
  };
}

export const createRepository = (pool: Pool) => transactional(pool, methods);
export type Repository = ReturnType<typeof createRepository>;
export const exportSocial = (id: string, tx: Database) => methods(tx).exportData(id);
