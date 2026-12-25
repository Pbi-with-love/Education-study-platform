// Completed timers written with SQL, handled by the real event handlers.
import { db, register } from './fixtures.ts';
import { drain } from './events.ts';

export type Account = Awaited<ReturnType<typeof register>>;
export type Stay = { who: Account; from?: string; to?: string; role?: string };
const id = async (sql: string, values: unknown[]) => (await db.query(sql + ' RETURNING id', values)).rows[0].id as string;
const later = (iso: string, seconds: number) => new Date(Date.parse(iso) + seconds * 1000).toISOString();

export async function session(stays: Stay[], start = '2025-03-10T10:00:00.000Z', end = later(start, 1500),
  options: { type?: string; status?: string; event?: boolean } = {}) {
  const roomId = await id("INSERT INTO study_rooms(title,slug) VALUES('Study',$1)", [crypto.randomUUID()]);
  const sessionId = await id('INSERT INTO room_sessions(room_id,started_at,ended_at) VALUES($1,$2,$3)',
    [roomId, later(start, -3600), later(end, 3600)]);
  for (const { who, from = start, to = end, role = 'speaker' } of stays)
    await db.query(`INSERT INTO session_participants(session_id,user_id,joined_at,left_at,last_seen_at,participation_role)
      VALUES($1,$2,$3,$4,$4,$5)`, [sessionId, who.user.id, from, to, role]);
  const cycleId = await id(`INSERT INTO pomodoro_cycles(room_id,session_id,cycle_type,duration_minutes,started_at,
    ends_at,ended_at,sync_status) VALUES($1,$2,$3,25,$4,$5,$5,$6)`,
  [roomId, sessionId, options.type ?? 'focus', start, end, options.status ?? 'completed']);
  await db.query('INSERT INTO pomodoro_segments(cycle_id,started_at,ended_at) VALUES($1,$2,$3)', [cycleId, start, end]);
  let eventId = '';
  if (options.event ?? true) eventId = await id(
    "INSERT INTO domain_events(type,room_id,session_id,payload) VALUES('focus.completed',$1,$2,$3)",
    [roomId, sessionId, { cycleId, startedAt: start, endedAt: end }]);
  return { roomId, sessionId, cycleId, eventId };
}
export async function timer(...args: Parameters<typeof session>) {
  const made = await session(...args);
  await drain();
  return made;
}
export const draws = async (who: Account) => (await db.query(
  `SELECT to_char(day,'YYYY-MM-DD') AS day, item_key AS item FROM surprise_draws WHERE user_id=$1 ORDER BY day`,
  [who.user.id])).rows;
