import type { Pool, Database } from '../../platform/db.ts';
import type { RoomServer } from '../../platform/socket.ts';
import { createSessionService, type SessionPorts, type QuestionPorts, type PresencePorts } from './service.ts';
import { createSessionRepository } from './repository.ts';
import { createGoalService } from './goals.ts';
import { createSummaryService } from './summary.ts';
import { createHttp, createSessionRoutes, createGroupRoutes } from './http.ts';
import type { Groups } from '../groups/index.ts';
import { createSocketHandlers } from './socket.ts';
import { createPomodoroService } from './pomodoro.ts';
export type { JoinMessage } from './service.ts';
export type { SessionEvent } from './events.ts';
export function createSessionsModule({
  pool, logger,
  io,
  publicProfiles, messagesWithReactions, roomQuestions, questionCounts, groups,
  ...ports
}: SessionPorts & QuestionPorts & Pick<PresencePorts, 'publicProfiles' | 'messagesWithReactions'> & { groups: Pick<Groups, 'requireMember'>; pool: Pool; logger: import('../../platform/logger.ts').Logger; io: RoomServer }) {
  const repo = createSessionRepository(pool);
  const service = createSessionService({
    repo, logger, ...ports,
    presence: {
      publicProfiles, messagesWithReactions,
      visible: (id) => sockets.visible(id),
      announce: (id, closed) => sockets.announce(id, closed),
    },
  });
  const pomodoro = createPomodoroService({ repo, logger, isChill: ports.rooms.isChill });
  const goals = createGoalService(repo);
  const summary = createSummaryService(repo, ports.rooms, publicProfiles, questionCounts, groups);
  const sockets = createSocketHandlers(io, { ...service, ...goals, roomQuestions }, pomodoro, logger);
  const { startSession, endSessions, liveRooms,
    studyDays, studySessions, studyTotals, openStaySince, sessionUserIds } = service;
  // Closes the stays of a deleted account; the rest of the room is told after the commit.
  async function release(userId: string, tx: Database) {
    const closed: [string, Awaited<ReturnType<typeof service.closeAttendance>>][] = [];
    // Deleting the user writes these rows: lock them before the questions, as a vote does.
    await repo.within(tx).lockStarted(userId);
    for (const roomId of await service.openRooms(userId, tx))
      closed.push([roomId, await service.closeAttendance(roomId, userId, tx)]);
    return () => { for (const [roomId, result] of closed) sockets.announce(roomId, result); };
  }
  return {
    release,
    exportData: service.exportData,
    openRooms: service.openRooms,
    longestPresent: service.longestPresent,
    roomRoutes: createHttp(service),
    sessionRoutes: createSessionRoutes(summary),
    groupRoutes: createGroupRoutes(summary),
    togetherWeeks(sessionId: string, people: { userId: string; since: Date }[], timeZone: string, minMinutes: number,
      tx?: Database) {
      return (tx ? repo.within(tx) : repo).togetherWeeks(sessionId, people, timeZone, minMinutes);
    },
    sharedFocus(cycleId: string, people: { userId: string; since: Date }[], tx?: Database) {
      return (tx ? repo.within(tx) : repo).sharedFocus(cycleId, people);
    },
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
    livePreview: service.livePreview, liveRooms,
    studyDays,
    studySessions,
    studyTotals,
    openStaySince,
    sessionUserIds,
  };
}
export type Sessions = ReturnType<typeof createSessionsModule>;
