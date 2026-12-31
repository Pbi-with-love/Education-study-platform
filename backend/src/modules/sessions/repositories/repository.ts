import { seatMethods } from './seats.ts';
import { transactional, type Pool, type Database } from '../../../platform/db.ts';
import { attendanceMethods } from './attendance.ts';
import { pomodoroMethods } from './pomodoro.ts';
import { goalMethods } from './goals.ts';
import { studyStatsMethods } from './studyStats.ts';
export type { TimerRow } from './pomodoro.ts';

function methods(db: Database) {
  return {
    ...attendanceMethods(db),
    ...seatMethods(db),
    ...pomodoroMethods(db),
    ...goalMethods(db),
    ...studyStatsMethods(db),
    async ownData(userId: string) {
      return {
        stays: (await db.query(`SELECT s.room_id AS "roomId",p.session_id AS "sessionId",p.joined_at AS "joinedAt",
          p.left_at AS "leftAt",p.participation_role AS role FROM session_participants p
          JOIN room_sessions s ON s.id=p.session_id WHERE p.user_id=$1 ORDER BY p.joined_at,p.id`, [userId])).rows,
        goals: (await db.query(`SELECT session_id AS "sessionId",body,is_done AS done,created_at AS "createdAt"
          FROM session_goals WHERE user_id=$1 ORDER BY created_at,position`, [userId])).rows,
      };
    },
  };
}
export function createSessionRepository(pool: Pool) {
  return transactional(pool, methods);
}
export type SessionRepository = ReturnType<typeof createSessionRepository>;
