import type { Pool } from '../../platform/db.ts';
import type { RoomServer } from '../../platform/socket.ts';
import type { Rooms } from '../rooms/index.ts';
import { createSessionService, type SessionPorts } from './service.ts';
import { createSessionRepository } from './repository.ts';
import { createHttp } from './http.ts';
import { createSocketHandlers } from './socket.ts';
import { createPomodoroService } from './pomodoro.ts';
export type { JoinMessage, UnlockedAchievement } from './service.ts';
export function createSessionsModule({
  pool,
  io,
  ...ports
}: SessionPorts & { pool: Pool; io: RoomServer; rooms: Pick<Rooms, 'isHost' | 'isActive'> }) {
  const repo = createSessionRepository(pool);
  const service = createSessionService({ repo, ...ports });
  const pomodoro = createPomodoroService({ repo, isHost: ports.rooms.isHost });
  const { startSession, endSessions, busyRoomIds, liveSessions, studyMinutesByDay, totalStudyMinutes } =
    service;
  return {
    roomRoutes: createHttp(service),
    ...createSocketHandlers(io, ports.rooms, pomodoro),
    startSession,
    endSessions,
    busyRoomIds,
    liveSessions,
    studyMinutesByDay,
    totalStudyMinutes,
  };
}
export type Sessions = ReturnType<typeof createSessionsModule>;
