import type { Pool, Database } from '../../platform/db.ts';
import type { RoomServer } from '../../platform/socket.ts';
import { createSessionService, type SessionPorts, type QuestionPorts, type PresencePorts } from './services/service.ts';
import { createSessionRepository } from './repositories/repository.ts';
import { createGoalService } from './services/goals.ts';
import { createSummaryService } from './services/summary.ts';
import { createHttp, createSessionRoutes, createGroupRoutes, createEntryRoutes } from './routes/http.ts';
import type { Groups } from '../groups/index.ts';
import { createSocketHandlers } from './routes/socket.ts';
import type { MediaAccess } from '../media/index.ts';
import type { Rooms } from '../rooms/index.ts';
import { createAdmission } from './services/admission.ts';
import { createPomodoroService } from './services/pomodoro.ts';
export type { JoinMessage } from './services/service.ts';
export type { SessionEvent } from './services/events.ts';
export function createSessionsModule({
  pool, logger,
  io, watchRevoked, seatChanged, media, looks,
  publicProfiles, messagesWithReactions, roomQuestions, questionCounts, groups,
  ...ports
}: SessionPorts & QuestionPorts & Pick<PresencePorts, 'publicProfiles' | 'messagesWithReactions'> & { groups: Pick<Groups, 'requireMember'>; pool: Pool; rooms: { previewControl: Rooms['previewControl'] };
  looks: import('../identity/index.ts').Identity['seatedLooks']; media?: Pick<MediaAccess, 'onTabLeft' | 'userLeft' | 'preview' | 'previewPending' | 'markPreview' | 'close' | 'flags' | 'replay' | 'markClosed' | 'markUser'>;
  watchRevoked?: (roomId: string, revision: number) => void | Promise<void>;
  seatChanged?: (roomId: string, userId: string, leftPreviewOpen?: boolean) => void; logger: import('../../platform/logger.ts').Logger; io: RoomServer }) {
  const repo = createSessionRepository(pool);
  const claim = createAdmission();
  const service = createSessionService({
    repo, logger, media, claim, looks, ...ports,
    presence: {
      publicProfiles, messagesWithReactions,
      visible: (id) => sockets.visible(id),
      peer: (roomId, holdId) => sockets.peer(roomId, holdId),
      publishSeating: (roomId) => sockets.publishSeating(roomId),
      announce: (id, closed) => sockets.announce(id, closed),
    },
  });
  const pomodoro = createPomodoroService({ repo, logger, isChill: ports.rooms.isChill });
  const goals = createGoalService(repo);
  const summary = createSummaryService(repo, ports.rooms, publicProfiles, questionCounts, groups);
  const sockets = createSocketHandlers(io, { ...service, ...goals, roomQuestions }, pomodoro, logger,
    { claim, preview: ports.rooms.previewControl, profiles: publicProfiles, revoked: watchRevoked, media, seatChanged });
  const { startSession, endSessions, liveRooms,
    studyDays, studySessions, studyTotals, openStaySince, sessionUserIds } = service;
  // Both account deletion and suspension close stays before announcing the departure.
  async function release(userId: string, tx: Database, reason: 'deletion' | 'suspension' = 'deletion') {
    const closed: [string, Awaited<ReturnType<typeof service.closeAttendance>>][] = [];
    if (reason === 'suspension') {
      // Entry takes the user row first. No new stay can appear while we lock rooms in order.
      for (const id of await service.openRooms(userId, tx)) await ports.rooms.lockRoom(id, tx);
    } else {
      // Deleting the user writes these rows: lock them before the questions, as a vote does.
      await repo.within(tx).lockStarted(userId);
    }
    for (const roomId of await service.openRooms(userId, tx))
      closed.push([roomId, await service.closeAttendance(roomId, userId, tx)]);
    return () => {
      for (const [roomId, result] of closed) {
        if (reason === 'suspension') sockets.removeSockets(roomId, userId, null, result);
        else void service.announce(roomId, result);
      }
    };
  }
  return {
    openSessionIds(ids: string[], tx?: Database) {
      return (tx ? repo.within(tx) : repo).openSessionIds(ids);
    },
    completedFocus: repo.completedFocus,
    async countGoalSessions(userId: string, tx?: Database) {
      return (await (tx ? repo.within(tx) : repo).countGoalSessions(userId)).rows[0].n;
    },
    studyDayParts(people: {userId: string; since: string}[], zone: string, rooms: string[], tx?: Database) {
      return (tx ? repo.within(tx) : repo).studyDayParts(people,zone,rooms);
    },
    reachedGoals: repo.reachedGoals, liveSessionIds: repo.liveSessionIds,
    release,
    exportData: service.exportData,
    openRooms: service.openRooms,
    studyTimes: service.studyTimes,
    seatedHolds: service.seatedHolds, seatedRooms: service.seatedRooms,
    readyHolds: () => new Set(sockets.visible().flatMap(tab => tab.holdId ?? [])),
    longestPresent: service.longestPresent,
    roomRoutes: createHttp(service),
    entryRoutes: createEntryRoutes(service),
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
    async lockCurrentSession(roomId: string, tx: Database) {
      return (await repo.within(tx).activeSession(roomId)).rows[0]?.id;
    },
    lockDiscussion: service.lockDiscussion,
    places: service.places,
    holdMatches: service.holdMatches, appearanceChanged: service.appearanceChanged,
    closeAttendance: service.closeAttendance,
    startSession,
    prepareCreate: service.prepareCreate, claim, entryConflicts: service.entryConflicts,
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
