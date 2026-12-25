import type { DayPart, Goal, RoomPhase, PomodoroState, PomodoroCycleType } from '@nexus/contracts';
import { transactional, type Pool, type Database } from '../../../platform/db.ts';
type Id = { id: string };

export type TimerRow = {
  room_id: string;
  cycle_type: PomodoroCycleType;
  sync_status: PomodoroState['status'] | 'cancelled';
  ends_at: Date | null;
  remaining_ms: number | null;
};

// Merge stays per participant and session before intersecting them with focus segments.
const times = (bySession = false) => `WITH mine AS (
  SELECT p.session_id, s.room_id, p.user_id, s.started_at, s.ended_at,
    min(p.joined_at) FILTER (WHERE p.last_seen_at>p.joined_at) AS arrival,
    max(COALESCE(p.left_at,p.last_seen_at)) AS last_end,
    range_agg(tstzrange(p.joined_at, COALESCE(p.left_at,p.last_seen_at))) AS m
  FROM session_participants p JOIN room_sessions s ON s.id=p.session_id
  WHERE ${bySession ? 'p.session_id=$1' : 'p.user_id=$1'} AND COALESCE(p.left_at,p.last_seen_at) >= p.joined_at
  GROUP BY p.session_id, p.user_id, s.id
), focus AS (
  SELECT c.id AS cycle_id, c.session_id, mine.user_id,
    mine.m * tstzmultirange(tstzrange(g.started_at, GREATEST(g.started_at, COALESCE(g.ended_at,c.ends_at)))) AS m
  FROM mine
  JOIN pomodoro_cycles c ON c.session_id=mine.session_id AND c.cycle_type='focus'
  JOIN pomodoro_segments g ON g.cycle_id=c.id
  WHERE mine.m && tstzrange(g.started_at, GREATEST(g.started_at, COALESCE(g.ended_at,c.ends_at)))
)`;
// A completed cycle `c` of which `attended a` covers at least half.
const ATTENDED_COMPLETED = `c.sync_status='completed' AND NOT isempty(a.m)
  AND 2 * (SELECT sum(upper(r)-lower(r)) FROM unnest(a.m) r)
    >= (SELECT sum(g.ended_at-g.started_at) FROM pomodoro_segments g WHERE g.cycle_id=c.id)`;
const minutes = (column: 'study' | 'focus') =>
  `COALESCE(round(extract(epoch FROM (SELECT sum(upper(r)-lower(r)) FROM unnest(${column}) r))/60),0)::int`;

// Postgres chooses the second occurrence of an ambiguous midnight. Try the
// previous hour's offset too, accepting it only if it maps back to midnight.
const midnight = (day: string, zone = '$2') => {
  const local = '(' + day + ')';
  const earlier = `((${local} - interval '1 hour') AT TIME ZONE ${zone}) + interval '1 hour'`;
  return `CASE WHEN (${earlier}) AT TIME ZONE ${zone} = ${local} THEN ${earlier} ELSE ${local} AT TIME ZONE ${zone} END`;
};

/** CTEs ending in "pair": when any two of the people ($2 ids, $3 since) were both there. A stay counts to "end". */
const togetherPairs = (end: string, where: string) => `person AS (
  SELECT * FROM unnest($2::uuid[], $3::timestamptz[]) AS v(user_id, since)
), stay AS (
  SELECT p.user_id, range_agg(tstzrange(GREATEST(p.joined_at, v.since), ${end})) AS m
  FROM session_participants p JOIN person v USING (user_id)
  WHERE ${where} AND p.last_seen_at>p.joined_at AND ${end} > GREATEST(p.joined_at, v.since)
  GROUP BY p.user_id
), pair AS (
  SELECT range_agg(x) AS m FROM stay a JOIN stay b ON a.user_id<b.user_id, unnest(a.m * b.m) x
)`;

function methods(db: Database) {
  return {
    async openSessionIds(ids: string[]) {
      const { rows } = await db.query<{ id: string }>('SELECT id FROM room_sessions WHERE id=ANY($1) AND ended_at IS NULL', [ids]);
      return new Set(rows.map(row => row.id));
    },
    async completedFocus(people: {userId: string; since: string}[], from: Date, to: Date) {
      // Assign overlapping time to the earliest cycle-end day, including across midnight.
      return (await db.query<{userId: string; day: string; seconds: number}>(`
        WITH daily AS (
          SELECT p.user_id,(c.ended_at AT TIME ZONE 'UTC')::date AS day,
            range_agg(tstzrange(greatest(p.joined_at,g.started_at),least(p.left_at,g.ended_at))) AS spans
          FROM unnest($1::uuid[],$2::timestamptz[]) AS v(id,since)
          JOIN session_participants p ON p.user_id=v.id AND p.joined_at>v.since
          JOIN room_sessions s ON s.id=p.session_id AND s.ended_at IS NOT NULL
          JOIN pomodoro_cycles c ON c.session_id=s.id AND c.cycle_type='focus' AND c.sync_status='completed'
          JOIN pomodoro_segments g ON g.cycle_id=c.id
          WHERE c.ended_at >= $3 AND c.ended_at < $4 AND p.left_at IS NOT NULL AND g.ended_at IS NOT NULL
            AND greatest(p.joined_at,g.started_at)<least(p.left_at,g.ended_at)
          GROUP BY p.user_id,day
        ), unique_time AS (
          SELECT user_id,day,spans - coalesce(range_agg(spans) OVER (
            PARTITION BY user_id ORDER BY day ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
          ),'{}'::tstzmultirange) AS spans FROM daily
        )
        SELECT user_id AS "userId",day::text,extract(epoch FROM sum(upper(r)-lower(r)))::float8 AS seconds
        FROM unique_time,unnest(spans) r GROUP BY user_id,day ORDER BY user_id,day`,
        [people.map(p=>p.userId),people.map(p=>p.since),from,to])).rows;
    },
    async studyDayParts(people: {userId: string; since: string}[], zone: string, rooms: string[]) {
      const {rows} = await db.query<{id: string; part: DayPart; days: number}>(`
        WITH eligible AS (
          SELECT id,greatest(consent,clock_timestamp()-interval '28 days') AS since
          FROM unnest($1::uuid[],$2::timestamptz[]) AS inputs(id,consent)
        ), stays AS (
          SELECT p.user_id AS id,(p.joined_at+(p.left_at-p.joined_at)/2) AT TIME ZONE $3 AS middle
          FROM eligible e JOIN session_participants p ON p.user_id=e.id
          JOIN room_sessions s ON s.id=p.session_id
          WHERE s.room_id=ANY($4) AND s.ended_at IS NOT NULL AND p.joined_at>e.since
            AND p.left_at>=p.joined_at+interval '10 minutes'
        )
        SELECT id,CASE WHEN middle::time<'05:00' THEN 'night' WHEN middle::time<'12:00' THEN 'morning'
          WHEN middle::time<'17:00' THEN 'afternoon' WHEN middle::time<'22:00' THEN 'evening'
          ELSE 'night' END AS part,count(DISTINCT (middle-interval '5 hours')::date)::int AS days
        FROM stays GROUP BY id,part`, [people.map(p=>p.userId),people.map(p=>p.since),zone,rooms]);
      const result = new Map<string,Partial<Record<DayPart,number>>>();
      for (const {id,part,days} of rows) result.set(id,{...result.get(id),[part]:days});
      return result;
    },
    async liveSessionIds(ids: string[]) {
      return (await db.query<Id>(`SELECT DISTINCT s.id FROM room_sessions s
        JOIN session_participants p ON p.session_id=s.id WHERE s.ended_at IS NULL AND p.user_id=ANY($1)`,
        [ids])).rows.map(row => row.id);
    },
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
    places(roomId: string, userId: string) {
      return db.query<{ count: number; inside: boolean }>(
        `SELECT COUNT(*)::int AS count, COUNT(*) FILTER (WHERE p.user_id = $2) > 0 AS inside
         FROM room_sessions s JOIN session_participants p ON p.session_id = s.id
         WHERE s.room_id = $1 AND s.ended_at IS NULL AND p.left_at IS NULL`,
        [roomId, userId],
      );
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
    activeSession(roomId: string) {
      return db.query<Id & { phase: RoomPhase }>(
        `
        SELECT id,phase
        FROM room_sessions
        WHERE room_id = $1
          AND ended_at IS NULL
        ORDER BY started_at DESC
        LIMIT 1 FOR NO KEY UPDATE
      `,
        [roomId],
      );
    },
    lockStarted(userId: string) {
      return db.query(`SELECT id FROM room_sessions WHERE started_by_user_id=$1 AND ended_at IS NULL
        ORDER BY id FOR NO KEY UPDATE`, [userId]);
    },
    openRooms(userId: string) {
      return db.query<{ room_id: string }>(
        `SELECT DISTINCT s.room_id FROM room_sessions s JOIN session_participants p ON p.session_id=s.id
         WHERE s.ended_at IS NULL AND p.left_at IS NULL AND p.user_id=$1 ORDER BY s.room_id`, [userId]);
    },
    longestStay(roomId: string, users: string[]) {
      return db.query<{ user_id: string }>(
        `SELECT p.user_id FROM room_sessions s JOIN session_participants p ON p.session_id=s.id
         WHERE s.room_id=$1 AND s.ended_at IS NULL AND p.left_at IS NULL AND p.user_id=ANY($2)
         ORDER BY p.joined_at,p.user_id LIMIT 1`, [roomId, users]);
    },
    async ownData(userId: string) {
      return {
        stays: (await db.query(`SELECT s.room_id AS "roomId",p.session_id AS "sessionId",p.joined_at AS "joinedAt",
          p.left_at AS "leftAt",p.participation_role AS role FROM session_participants p
          JOIN room_sessions s ON s.id=p.session_id WHERE p.user_id=$1 ORDER BY p.joined_at,p.id`, [userId])).rows,
        goals: (await db.query(`SELECT session_id AS "sessionId",body,is_done AS done,created_at AS "createdAt"
          FROM session_goals WHERE user_id=$1 ORDER BY created_at,position`, [userId])).rows,
      };
    },
    openSession(roomId: string, userId: string, title: string, mode: string) {
      return db.query<Id>(
        `
          INSERT INTO room_sessions (
            room_id,
            started_by_user_id,
            title,
            session_mode,
            started_at
          )
          VALUES ($1, $2, $3, $4, clock_timestamp())
          ON CONFLICT (room_id) WHERE ended_at IS NULL DO NOTHING
          RETURNING id
        `,
        [roomId, userId, title, mode],
      );
    },
    insertAttendance(sessionId: string, userId: string, role: string, refresh = false) {
      // xmax is 0 only for a new row, not for a stay that continues.
      return db.query<{ joined_at: Date; inserted: boolean }>(
        `WITH stamp AS (SELECT clock_timestamp() AS t)
         INSERT INTO session_participants AS p (session_id,user_id,joined_at,last_seen_at,participation_role)
         SELECT $1,$2,t,t,$3 FROM stamp
         ON CONFLICT (session_id,user_id) WHERE left_at IS NULL
         DO UPDATE SET last_seen_at=EXCLUDED.last_seen_at
         WHERE $4 AND p.last_seen_at > p.joined_at
         RETURNING joined_at,xmax=0 AS inserted`,
        [sessionId, userId, role, refresh],
      );
    },
    confirm(sessionId: string, userId: string) {
      return db.query<{ seen: boolean }>(
        `WITH stay AS (
           SELECT id,last_seen_at>joined_at AS seen FROM session_participants
           WHERE session_id=$1 AND user_id=$2 AND left_at IS NULL FOR NO KEY UPDATE
         )
         UPDATE session_participants p SET last_seen_at=clock_timestamp()
         FROM stay WHERE p.id=stay.id RETURNING stay.seen`, [sessionId, userId],
      );
    },
    heartbeat(sessions: string[], users: string[]) {
      return db.query(
        `WITH visible AS (
           SELECT p.id FROM session_participants p
           JOIN unnest($1::uuid[], $2::uuid[]) AS v(session_id,user_id)
             USING (session_id,user_id)
           WHERE p.left_at IS NULL FOR NO KEY UPDATE OF p SKIP LOCKED
         )
         UPDATE session_participants p SET last_seen_at=clock_timestamp()
         FROM visible WHERE p.id=visible.id`, [sessions, users],
      );
    },
    staleRooms(roomId?: string) {
      return db.query<{ room_id: string }>(
        `SELECT DISTINCT s.room_id FROM room_sessions s JOIN session_participants p ON p.session_id=s.id
         WHERE s.ended_at IS NULL AND p.left_at IS NULL AND ($1::uuid IS NULL OR s.room_id=$1)
           AND p.last_seen_at < clock_timestamp()-interval '30 seconds'`, [roomId],
      );
    },
    closeStays(sessionId: string, userId: string | undefined, staleOnly: boolean, visible: string[]) {
      return db.query<{ user_id: string; seen: boolean; joined_at: Date; left_at: Date }>(
        `UPDATE session_participants
         SET left_at = CASE WHEN last_seen_at < clock_timestamp()-interval '30 seconds'
                            THEN last_seen_at ELSE clock_timestamp() END
         WHERE session_id=$1 AND left_at IS NULL AND ($2::uuid IS NULL OR user_id=$2)
           AND (NOT $3 OR last_seen_at < clock_timestamp()-interval '30 seconds')
           AND user_id <> ALL($4::uuid[])
         RETURNING user_id,last_seen_at>joined_at AS seen,joined_at,left_at`,
        [sessionId, userId, staleOnly, visible],
      );
    },
    endSession(sessionId: string) {
      return db.query<{ phase: RoomPhase; ended_at: Date }>(
        `UPDATE room_sessions s
         SET ended_at = GREATEST(started_at, COALESCE(
           (SELECT max(left_at) FROM session_participants WHERE session_id=s.id), clock_timestamp()))
         WHERE id=$1 AND ended_at IS NULL AND NOT EXISTS (
           SELECT 1 FROM session_participants WHERE session_id=s.id AND left_at IS NULL
         ) RETURNING phase,ended_at`, [sessionId],
      );
    },
    controlStays(roomIds: string[]) {
      return db.query<{
        room_id: string; user_id: string; joined: number | null; away_ms: number;
      }>(
        `SELECT s.room_id,p.user_id,
           extract(epoch FROM min(p.joined_at) FILTER (WHERE p.left_at IS NULL))::float8 AS joined,
           extract(epoch FROM clock_timestamp()-max(coalesce(p.left_at,p.last_seen_at)))::float8*1000 AS away_ms
         FROM room_sessions s JOIN session_participants p ON p.session_id=s.id
         WHERE s.room_id=ANY($1) AND s.ended_at IS NULL GROUP BY s.room_id,p.user_id`, [roomIds],
      );
    },
    openStays(roomId: string) {
      return db.query<{ session_id: string; user_id: string | null; seen: boolean }>(
        `SELECT s.id AS session_id, p.user_id, p.last_seen_at>p.joined_at AS seen
         FROM room_sessions s LEFT JOIN session_participants p ON p.session_id=s.id AND p.left_at IS NULL
         WHERE s.room_id=$1 AND s.ended_at IS NULL`, [roomId],
      );
    },
    state(roomId: string) {
      return db.query<TimerRow & { session_id: string | null; phase: RoomPhase | null; stamp: Date }>(
        `SELECT clock_timestamp() AS stamp,s.id AS session_id,s.phase,c.room_id,c.cycle_type,c.sync_status,c.ends_at,c.remaining_ms
         FROM (SELECT $1::uuid AS id) r
         LEFT JOIN room_sessions s ON s.room_id=r.id AND s.ended_at IS NULL
         LEFT JOIN pomodoro_cycles c ON c.room_id=r.id AND c.session_id=s.id AND c.sync_status IN ('running','paused')`,
        [roomId],
      );
    },
    sessionExists(sessionId: string) {
      return db.query('SELECT id FROM room_sessions WHERE id=$1', [sessionId]);
    },
    rhythm(roomId: string) {
      return db.query<{ phase: RoomPhase; ended: boolean; cycle_type: PomodoroCycleType | null }>(
        `SELECT s.phase, s.ended_at IS NOT NULL AS ended, c.cycle_type
         FROM room_sessions s LEFT JOIN pomodoro_cycles c ON c.session_id=s.id AND c.sync_status IN ('running','paused')
         WHERE s.room_id=$1 ORDER BY s.ended_at IS NULL DESC LIMIT 1`, [roomId],
      );
    },
    setPhase(roomId: string, phase: RoomPhase) {
      return db.query('UPDATE room_sessions SET phase=$2 WHERE room_id=$1 AND ended_at IS NULL', [roomId, phase]);
    },
    startCycle(roomId: string, userId: string, type: PomodoroCycleType, duration: number) {
      return db.query<TimerRow>(
        `WITH session AS (
           SELECT id FROM room_sessions WHERE room_id=$1 AND ended_at IS NULL FOR NO KEY UPDATE
         ), stamp AS (SELECT id,clock_timestamp() AS t FROM session), started AS (
           INSERT INTO pomodoro_cycles(room_id,session_id,started_by_user_id,cycle_type,duration_minutes,started_at,ends_at)
           SELECT $1,id,$2,$3,ceil($4::float8)::int,t,t+$4*interval '1 minute' FROM stamp
           ON CONFLICT (room_id) WHERE sync_status IN ('running','paused') DO NOTHING RETURNING *
         ), opened AS (
           INSERT INTO pomodoro_segments(cycle_id,started_at) SELECT id,started_at FROM started
         ) SELECT * FROM started`, [roomId, userId, type, duration],
      );
    },
    async changeCycle(roomId: string, action: 'pause' | 'resume' | 'cancel') {
      const result = await db.query<TimerRow & { id: string; moment: string }>(
        `WITH live AS (
           SELECT id FROM pomodoro_cycles WHERE room_id=$1 AND sync_status IN ('running','paused')
           FOR NO KEY UPDATE
         ), stamp AS (SELECT id,clock_timestamp() AS t FROM live)
           UPDATE pomodoro_cycles c SET
             sync_status=CASE $2 WHEN 'pause' THEN 'paused' WHEN 'resume' THEN 'running' ELSE 'cancelled' END,
             remaining_ms=CASE WHEN $2='pause' THEN round(extract(epoch FROM ends_at-t)*1000)::int END,
             ends_at=CASE WHEN $2='resume' THEN t+remaining_ms*interval '1 ms' END,
             ended_at=CASE WHEN $2='cancel' THEN t END
           FROM stamp WHERE c.id=stamp.id AND (
             (sync_status='running' AND ends_at>t AND $2 IN ('pause','cancel')) OR
             (sync_status='paused' AND $2 IN ('resume','cancel'))
           ) RETURNING c.*,t::text AS moment`, [roomId, action],
      );
      // A concurrent resume can insert a segment while we wait on the cycle lock.
      // Use a fresh statement snapshot, retaining the exact Postgres timestamp.
      const row = result.rows[0];
      if (row) {
        await db.query(action === 'resume'
          ? 'INSERT INTO pomodoro_segments(cycle_id,started_at) VALUES ($1,$2)'
          : 'UPDATE pomodoro_segments SET ended_at=$2 WHERE cycle_id=$1 AND ended_at IS NULL',
        [row.id, row.moment]);
      }
      return result;
    },
    lockCycle(roomId: string) {
      return db.query(
        `SELECT id FROM pomodoro_cycles WHERE room_id=$1 AND sync_status IN ('running','paused')
         FOR NO KEY UPDATE`, [roomId],
      );
    },
    dueRooms() {
      return db.query<{ room_id: string }>(
        "SELECT room_id FROM pomodoro_cycles WHERE sync_status='running' AND ends_at<=clock_timestamp()",
      );
    },
    async completeDueCycles(roomId?: string) {
      const result = await db.query<{
        id: string; room_id: string; session_id: string; cycle_type: PomodoroCycleType; started_at: Date; ended_at: Date;
      }>(
        `UPDATE pomodoro_cycles SET sync_status='completed',ended_at=ends_at
         WHERE sync_status='running' AND ends_at<=clock_timestamp() AND ($1::uuid IS NULL OR room_id=$1)
         RETURNING id,room_id,session_id,cycle_type,started_at,ended_at`, [roomId],
      );
      if (result.rowCount) await db.query(
        `UPDATE pomodoro_segments p SET ended_at=c.ends_at FROM pomodoro_cycles c
         WHERE p.cycle_id=c.id AND c.id=ANY($1) AND p.ended_at IS NULL`,
        [result.rows.map(row => row.id)],
      );
      return result;
    },
    async cancelSessionCycle(sessionId: string) {
      const result = await db.query<{ id: string }>(
        `UPDATE pomodoro_cycles c SET sync_status='cancelled', ended_at=greatest(c.started_at,s.ended_at)
         FROM room_sessions s WHERE s.id=$1 AND c.session_id=s.id AND c.sync_status IN ('running','paused')
         RETURNING c.id`, [sessionId],
      );
      // A second statement sees a segment opened while the first one waited for the cycle.
      if (result.rowCount) await db.query(
        `UPDATE pomodoro_segments p SET ended_at=greatest(p.started_at,c.ended_at) FROM pomodoro_cycles c
         WHERE p.cycle_id=c.id AND c.id=ANY($1) AND p.ended_at IS NULL`,
        [result.rows.map(row => row.id)],
      );
      return result;
    },
    studyDays(userId: string, timeZone: string, since: Date | null) {
      // shortcut: reads the whole history of the user, filter by session once that is slow.
      return db.query<{ date: string; studyMinutes: number; focusMinutes: number; rooms: number; streakDay: boolean }>(
        `${times()}, parts AS (
           SELECT d::date AS day, x.study, x.room_id,
             x.r * tstzrange(${midnight('d')}, ${midnight("d + interval '1 day'")}) AS r
           FROM (
             SELECT true AS study, room_id, unnest(m) AS r FROM mine
             UNION ALL SELECT false, NULL::uuid, unnest(m) FROM focus
           ) x CROSS JOIN LATERAL generate_series(
             date_trunc('day', lower(x.r) AT TIME ZONE $2), date_trunc('day', upper(x.r) AT TIME ZONE $2),
             interval '1 day') AS d
         ), measured AS (
           SELECT day, range_agg(r) FILTER (WHERE study) AS study, range_agg(r) FILTER (WHERE NOT study) AS focus,
             count(DISTINCT room_id)::int AS rooms
           FROM parts WHERE NOT isempty(r) GROUP BY day
         ), attended AS (
           SELECT cycle_id, range_agg(m) AS m FROM focus GROUP BY cycle_id
         ), streak AS (
           SELECT DISTINCT (c.ended_at AT TIME ZONE $2)::date AS day
           FROM attended a JOIN pomodoro_cycles c ON c.id=a.cycle_id
           WHERE ${ATTENDED_COMPLETED}
         )
         SELECT to_char(day,'YYYY-MM-DD') AS date,
           ${minutes('study')} AS "studyMinutes", ${minutes('focus')} AS "focusMinutes",
           COALESCE(rooms,0) AS rooms, streak.day IS NOT NULL AS "streakDay"
         FROM measured FULL JOIN streak USING (day)
         WHERE $3::timestamptz IS NULL OR day >= ($3::timestamptz AT TIME ZONE $2)::date
         ORDER BY day`,
        [userId, timeZone, since],
      );
    },
    studySessions(filter: { userId: string } | { sessionId: string }) {
      const bySession = 'sessionId' in filter;
      return db.query<{
        userId: string; startedAt: Date; endedAt: Date | null;
        sessionId: string; roomId: string; studySeconds: number; focusSeconds: number; lastEndedAt: Date;
        // Date loses the microseconds needed when writing the same timestamp back.
        lastEndedAtIso: string;
      }>(
        `${times(bySession)}, focused AS (
           SELECT session_id, user_id, range_agg(m) AS spans FROM focus GROUP BY session_id,user_id
         )
         SELECT user_id AS "userId", started_at AS "startedAt", ended_at AS "endedAt",
           session_id AS "sessionId", room_id AS "roomId", last_end AS "lastEndedAt",
           to_char(last_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "lastEndedAtIso",
           COALESCE((SELECT sum(extract(epoch FROM upper(r)-lower(r))) FROM unnest(m) r),0)::float8 AS "studySeconds",
           COALESCE((SELECT sum(extract(epoch FROM upper(r)-lower(r))) FROM unnest(spans) r),0)::float8 AS "focusSeconds"
         FROM mine LEFT JOIN focused USING (session_id,user_id)
         ${bySession ? 'WHERE arrival IS NOT NULL ORDER BY arrival,user_id' : ''}`,
        [bySession ? filter.sessionId : filter.userId],
      );
    },
    countGoalSessions(userId: string) {
      return db.query<{ n: number }>(
        `${times()}, attended AS (
           SELECT cycle_id, range_agg(m) AS m FROM focus GROUP BY cycle_id
         )
         SELECT count(DISTINCT c.session_id)::int AS n
         FROM attended a JOIN pomodoro_cycles c ON c.id=a.cycle_id
         WHERE ${ATTENDED_COMPLETED} AND EXISTS(
           SELECT 1 FROM session_goals sg WHERE sg.session_id=c.session_id AND sg.user_id=$1 AND sg.is_done)`,
        [userId]);
    },
    studyTotals(userId: string) {
      return db.query<{ studyMinutes: number; focusMinutes: number }>(
        `${times()}, total AS (
           SELECT (SELECT range_agg(m) FROM mine) AS study, (SELECT range_agg(m) FROM focus) AS focus
         )
         SELECT ${minutes('study')} AS "studyMinutes", ${minutes('focus')} AS "focusMinutes" FROM total`,
        [userId],
      );
    },
    // Seconds of a completed focus cycle, while its timer ran, in which at least two of the people were there.
    async sharedFocus(cycleId: string, people: { userId: string; since: Date }[]) {
      // A stay that is still open counts to the end of the cycle.
      const end = 'COALESCE(p.left_at, (SELECT ended_at FROM cycle))';
      const { rows } = await db.query<{ seconds: number }>(
        `WITH cycle AS (
           SELECT id,session_id,ended_at FROM pomodoro_cycles
           WHERE id=$1 AND cycle_type='focus' AND sync_status='completed'
         ), run AS (
           SELECT range_agg(tstzrange(g.started_at,g.ended_at)) AS m
           FROM cycle c JOIN pomodoro_segments g ON g.cycle_id=c.id
         ), ${togetherPairs(end, 'p.session_id=(SELECT session_id FROM cycle)')}
         SELECT COALESCE(round(sum(extract(epoch FROM upper(r)-lower(r)))),0)::int AS seconds
         FROM unnest((SELECT range_agg(x) FROM pair, unnest(pair.m) x) * (SELECT m FROM run)) r`,
        [cycleId, people.map(p => p.userId), people.map(p => p.since)]);
      return rows[0].seconds;
    },
    // Weeks in which at least two of the people had `minutes` together in this session, in one piece or several.
    async togetherWeeks(sessionId: string, people: { userId: string; since: Date }[], timeZone: string, minutes: number) {
      const { rows } = await db.query<{ week: string }>(
        `WITH ${togetherPairs('COALESCE(p.left_at, p.last_seen_at)', 'p.session_id=$1')}, part AS (
           SELECT w::date AS week, x * tstzrange(${midnight('w', '$4')}, ${midnight("w + interval '7 days'", '$4')}) AS r
           FROM pair, unnest(pair.m) x CROSS JOIN LATERAL generate_series(
             date_trunc('week', lower(x) AT TIME ZONE $4), date_trunc('week', upper(x) AT TIME ZONE $4),
             interval '7 days') AS w
         )
         SELECT to_char(week,'YYYY-MM-DD') AS week FROM part WHERE NOT isempty(r)
         GROUP BY week HAVING sum(upper(r)-lower(r)) >= $5::int * interval '1 minute' ORDER BY week`,
        [sessionId, people.map(p => p.userId), people.map(p => p.since), timeZone, minutes]);
      return rows.map(row => row.week);
    },
    // The newest ended session of these rooms with at least a minute of study, all people added up.
    lastStudied(roomIds: string[]) {
      return db.query<Id>(
        `SELECT s.id FROM room_sessions s WHERE s.room_id=ANY($1) AND s.ended_at IS NOT NULL AND (
           SELECT round(sum(extract(epoch FROM upper(r)-lower(r)))/60) FROM (
             SELECT range_agg(tstzrange(p.joined_at, COALESCE(p.left_at,p.last_seen_at))) AS m
             FROM session_participants p
             WHERE p.session_id=s.id AND COALESCE(p.left_at,p.last_seen_at) >= p.joined_at
             GROUP BY p.user_id HAVING bool_or(p.last_seen_at>p.joined_at)
           ) person, unnest(person.m) r
         ) >= 1
         ORDER BY s.ended_at DESC, s.id LIMIT 1`, [roomIds]);
    },
    openStaySince(userId: string) {
      return db.query<{ since: Date | null }>(
        'SELECT min(joined_at) AS since FROM session_participants WHERE user_id=$1 AND left_at IS NULL', [userId],
      );
    },
    sessionUserIds(sessionId: string) {
      return db.query<{ user_id: string }>(
        'SELECT DISTINCT user_id FROM session_participants WHERE session_id=$1 AND user_id IS NOT NULL', [sessionId],
      );
    },

    liveRooms() {
      return db.query<Id & { room_id: string; cycle_type: PomodoroCycleType | null }>(
        `SELECT s.id,s.room_id,c.cycle_type FROM room_sessions s
         LEFT JOIN pomodoro_cycles c ON c.session_id=s.id AND c.sync_status IN ('running','paused')
         WHERE s.ended_at IS NULL`,
      );
    },
  };
}
export function createSessionRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type SessionRepository = ReturnType<typeof createSessionRepository>;
