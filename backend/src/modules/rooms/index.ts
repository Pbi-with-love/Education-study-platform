import type { Database, Pool } from '../../platform/db.ts';
import type { Pipeline } from '../../platform/pipeline.ts';
import type { Access } from './policies/policy.ts';
export { canSend, type Access } from './policies/policy.ts';
import { createRoomService } from './services/service.ts';
import { createRoomRepository } from './repositories/repository.ts';
import { createTopicService } from './services/topics.ts';
import { createReportService, type ReportedContent } from './services/reports.ts';
import { createHttp } from './routes/http.ts';
import { registerClose, roleGuard } from './routes/socket.ts';
import { createPreviewControl } from './services/preview.ts';
import { createRoomAccount } from './services/account.ts';
import { createPlacement } from './services/placement.ts';
import { describeError, type Logger } from '../../platform/logger.ts';
import { createHallView } from './services/hall.ts';
import { createHallRoutes, hallReads, type HallAuthenticate, type HallProjection } from './routes/hall.http.ts';
export { hallReads, type HallAuthenticate, type HallProjection } from './routes/hall.http.ts';
import { createListed } from './services/view.ts';
export { entryError, roomClosedError, type RoomView, type RoomSessions, type ClosedStays } from './services/service.ts';
export function createRoomsModule({
  pool, reportedContent, logger, now, hallChanged, hall, authenticateHall,
  ...deps
}: { pool: Pool; reportedContent: ReportedContent; logger: Logger; now: () => number;
  hallChanged: { tables: () => void; room: (roomId: string) => Promise<void>; banChanged: (userId: string) => void };
  hall: HallProjection; authenticateHall: HallAuthenticate;
} & Omit<Parameters<typeof createRoomService>[0], 'repo' | 'created' | 'banChanged' | 'previewChanged'>) {
  const repo = createRoomRepository(pool);
  const placeTables = createPlacement({ repo, sessions: deps.sessions, now, changed: hallChanged.tables });
  // A room is made whether or not its table could be handed out: the job tries again.
  async function created(roomId: string) {
    try {
      await placeTables();
    } catch (error) {
      logger.error({ err: describeError(error) }, '[hall placement]');
    }
    await hallChanged.room(roomId);
  }
  const service = createRoomService({ repo, ...deps, created, banChanged: hallChanged.banChanged });
  const hallView = createHallView({ repo, sessions: deps.sessions, identity: deps.identity,
    listed: createListed(deps) });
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
    placeTables,
    async publicRoom(roomId: string) {
      const room = (await repo.findRoom(roomId)).rows[0];
      return room && room.visibility === 'public' && !room.group_id
        ? { preview: room.preview_enabled !== false } : undefined;
    },
    friendTables: hallView.friendTables,
    hallRoutes: createHallRoutes(hallView, hall, hallReads(hall, authenticateHall, logger)),
    async listedTopicIds(ids: string[], tx?: Database) {
      const { rows } = await (tx ? repo.within(tx) : repo).listTopics(ids);
      return new Set(rows.map(row => row.id));
    },
    reportCounts(ids: string[], tx?: Database) {
      return (tx ? repo.within(tx) : repo).reportCounts(ids);
    },
    reportConnections(userId: string, tx?: Database, only?: string[] | null) {
      return (tx ? repo.within(tx) : repo).reportConnections(userId,only);
    },
    previewControl: createPreviewControl({ repo, ...deps, previewChanged: hallChanged.room }),
    mentionable: service.mentionable,
    async bannedAmong(roomId: string, userIds: string[], tx: Database) {
      const { rows } = await repo.within(tx).mentionCandidates(roomId, userIds);
      return new Set(rows.filter(row => row.member_status === 'banned').map(row => row.user_id));
    },
    // The rooms among these that the person is still in: host, active member or member of its group.
    async placesFor(userId: string, roomIds: string[], tx?: Database) {
      const rows = roomIds.length ? (await (tx ? repo.within(tx) : repo).places(userId, roomIds)).rows : [];
      const groups = await deps.groups.placesFor(userId, rows.flatMap(row => row.groupId ?? []), tx);
      return new Map(rows.filter(row => row.isHost || (row.status !== 'banned'
        && (row.status === 'active' || !!(row.groupId && groups.get(row.groupId)?.isMember))))
        .map(({ id, slug, title }) => [id, { id, slug, title }]));
    },
    entrySlug: service.entrySlug, allRooms: service.allRooms, closeByAdmin: service.closeByAdmin,
    account: createRoomAccount(repo, deps.sessions, deps.announceClosed),
    ...createHttp(service, createTopicService({ repo }), createReportService(repo, deps.identity, reportedContent, deps.groups,
      (roomId, userId) => deps.sessions.watching(roomId, userId))),
    roleGuard: roleGuard(service),
    registerSocket: (pipe: Pipeline<Access>) => registerClose(pipe, service.closeRoom),
    lockRoom,
    memberRoles,
    admitMember,
    checkEntryAccount: service.checkEntryAccount,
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
export { adminReports, reportsAbout, reportForUpdate, handleReport } from './repositories/repository.ts';
