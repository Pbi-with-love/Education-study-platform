import type { Goal } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';

export function goalMethods(db: Database) {
  return {
    async reachedGoals(people: {userId: string; since: string}[], before: {at: string; id: string} | null,
      limit: number, roomIds: string[]) {
      return (await db.query<{userId: string; id: string; at: string; count: number}>(`
        SELECT p."userId",x.* FROM jsonb_to_recordset($1) p("userId" uuid,since timestamptz)
        CROSS JOIN LATERAL (
          SELECT id,to_char(last_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at,count
          FROM (
            SELECT md5(concat_ws(':','goals',g.user_id,g.session_id)) COLLATE "C" AS id,
              max(g.first_done_at) AS last_at,count(*)::int AS count
            FROM session_goals g JOIN room_sessions s ON s.id=g.session_id
            WHERE g.user_id=p."userId" AND g.is_done AND g.first_done_at>=p.since
              AND s.ended_at IS NOT NULL AND s.room_id=ANY($5)
            GROUP BY g.user_id,g.session_id
          ) grouped WHERE $2::timestamptz IS NULL OR (last_at,id)<($2,$3)
          ORDER BY last_at DESC,id DESC LIMIT $4
        ) x ORDER BY x.at DESC,x.id DESC LIMIT $4`,
        [JSON.stringify(people),before?.at,before?.id,limit,roomIds])).rows;
    },
    goals(sessionId: string, userId?: string) {
      return db.query<Goal & { userId: string }>(
        `SELECT user_id AS "userId",id,body AS text,is_done AS done FROM session_goals
         WHERE session_id=$1 AND ($2::uuid IS NULL OR user_id=$2) ORDER BY user_id,position`, [sessionId,userId]);
    },
    goalSummary(sessionId: string, userId: string) {
      return db.query<{ goalsDone: number; goalsTotal: number; goals: Goal[] }>(
        `SELECT count(*)::int AS "goalsTotal", count(*) FILTER (WHERE is_done)::int AS "goalsDone",
           coalesce(json_agg(json_build_object('id',id,'text',body,'done',is_done) ORDER BY position)
             FILTER (WHERE user_id=$2), '[]') AS goals
         FROM session_goals WHERE session_id=$1`, [sessionId,userId]);
    },
    removeGoals(sessionId: string, userId: string, keep: string[]) {
      return db.query('DELETE FROM session_goals WHERE session_id=$1 AND user_id=$2 AND id<>ALL($3::uuid[])',
        [sessionId,userId,keep]);
    },
    addGoal(sessionId: string, userId: string, position: number, text: string) {
      return db.query('INSERT INTO session_goals(session_id,user_id,position,body) VALUES($1,$2,$3,$4)',
        [sessionId,userId,position,text]);
    },
    editGoal(id: string, position: number, text: string) {
      return db.query('UPDATE session_goals SET position=$2,body=$3 WHERE id=$1', [id,position,text]);
    },
    toggleGoal(sessionId: string, userId: string, goalId: string, done: boolean) {
      return db.query<{ first: boolean }>(
        `WITH prior AS (
           SELECT id,first_done_at FROM session_goals WHERE session_id=$1 AND user_id=$2 AND id=$3 AND is_done<>$4
         )
         UPDATE session_goals g SET is_done=$4,
           first_done_at=CASE WHEN $4 THEN coalesce(g.first_done_at,clock_timestamp()) ELSE g.first_done_at END
         FROM prior WHERE g.id=prior.id RETURNING $4 AND prior.first_done_at IS NULL AS first`,
        [sessionId,userId,goalId,done]);
    },
  };
}
