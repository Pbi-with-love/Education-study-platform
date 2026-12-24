import type { Pool } from '../../platform/db.ts';
import type { RoomServer } from '../../platform/socket.ts';
import { createSessionService, type SessionPorts, type QuestionPorts, type PresencePorts } from './service.ts';
import { createSessionRepository } from './repository.ts';
import { createGoalService } from './goals.ts';
import { createSummaryService } from './summary.ts';
import { createHttp, createSessionRoutes } from './http.ts';
import { createSocketHandlers } from './socket.ts';
import { createPomodoroService } from './pomodoro.ts';
export type { JoinMessage } from './service.ts';
export type { SessionEvent } from './events.ts';
export function createSessionsModule({
  pool,
  io,
  publicProfiles, messagesWithReactions, roomQuestions, questionCounts,
  ...ports
}: SessionPorts & QuestionPorts & Pick<PresencePorts, 'publicProfiles' | 'messagesWithReactions'> & { pool: Pool; io: RoomServer }) {
  const repo = createSessionRepository(pool);
  const service = createSessionService({
    repo, ...ports,
    presence: {
      publicProfiles, messagesWithReactions,
      visible: (id) => sockets.visible(id),
      announce: (id, closed) => sockets.announce(id, closed),
    },
  });
  const pomodoro = createPomodoroService({ repo, isChill: ports.rooms.isChill });
  const goals = createGoalService(repo);
  const summary = createSummaryService(repo, ports.rooms, publicProfiles, questionCounts);
  const sockets = createSocketHandlers(io, { ...service, ...goals, roomQuestions }, pomodoro);
  const { startSession, endSessions, busyRoomIds, liveSessions,
    studyDays, studySessions, studyTotals, openStaySince, sessionUserIds } = service;
  return {
    roomRoutes: createHttp(service),
    sessionRoutes: createSessionRoutes(summary),
    ...sockets,
    async attendance() {
      await service.attendance();
      await sockets.refreshAll();
    },
    lockDiscussion: service.lockDiscussion,
    places: service.places,
    closeAttendance: service.closeAttendance,
    startSession,
    endSessions,
    busyRoomIds,
    liveSessions,
    studyDays,
    studySessions,
    studyTotals,
    openStaySince,
    sessionUserIds,
  };
}
export type Sessions = ReturnType<typeof createSessionsModule>;
