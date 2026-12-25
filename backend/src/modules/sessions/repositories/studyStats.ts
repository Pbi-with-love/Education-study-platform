import type { DayPart } from '@nexus/contracts';
import type { Database } from '../../../platform/db.ts';
type Id = { id: string };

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

export function studyStatsMethods(db: Database) {
  return {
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
  };
}
