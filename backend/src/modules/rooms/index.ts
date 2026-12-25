import type { Pool } from '../../platform/db.ts';
import type { Pipeline } from '../../platform/pipeline.ts';
import type { Access } from './policy.ts';
export { canSend, type Access } from './policy.ts';
import { createRoomService } from './service.ts';
import { createRoomRepository } from './repository.ts';
import { createTopicService } from './topics.ts';
import { createReportService, type ReportedContent } from './reports.ts';
import { createHttp } from './http.ts';
import { registerClose, roleGuard } from './socket.ts';
import { createRoomAccount } from './account.ts';
export { entryError, roomClosedError, type RoomView, type RoomSessions, type ClosedStays } from './service.ts';
export function createRoomsModule({
  pool, reportedContent,
  ...deps
}: { pool: Pool; reportedContent: ReportedContent } & Omit<Parameters<typeof createRoomService>[0], 'repo'>) {
  const repo = createRoomRepository(pool);
  const service = createRoomService({ repo, ...deps });
  const {
    lockRoom,
    memberRoles,
    admitMember,
    touchMember,
    recheckSocketMember,
    requireSocketMember,
    publicRoomIds,
    readAccess,
    isChill, isBanned,
    roomTitles,
    primaryTopics,
    topicsByIds,
    countJoinedRooms,
    groupRoom, groupIdOf, groupRoomIds,
  } = service;
  return {
    mentionable: service.mentionable,
    entrySlug: service.entrySlug, allRooms: service.allRooms, closeByAdmin: service.closeByAdmin,
    account: createRoomAccount(repo, deps.sessions, deps.announceClosed),
    ...createHttp(service, createTopicService({ repo }), createReportService(repo, deps.identity, reportedContent, deps.groups,
      (roomId, userId) => deps.sessions.watching(roomId, userId))),
    roleGuard: roleGuard(service),
    registerSocket: (pipe: Pipeline<Access>) => registerClose(pipe, service.closeRoom),
    lockRoom,
    memberRoles,
    admitMember,
    touchMember,
    recheckSocketMember,
    requireSocketMember,
    publicRoomIds,
    readAccess,
    isChill, isBanned,
    roomTitles,
    primaryTopics,
    topicsByIds,
    countJoinedRooms,
    groupRoom, groupIdOf, groupRoomIds,
  };
}
export type Rooms = ReturnType<typeof createRoomsModule>;
export { adminReports, reportsAbout, reportForUpdate, handleReport } from './repository.ts';
