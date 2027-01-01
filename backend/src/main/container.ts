import { randomInt, randomUUID } from 'node:crypto';
import { createIdentityModule } from '../modules/identity/index.ts';
import { createGroupsModule } from '../modules/groups/index.ts';
import { canSend, createRoomsModule, type Access } from '../modules/rooms/index.ts';
import { createSessionsModule } from '../modules/sessions/index.ts';
import { createDiscussionModule } from '../modules/discussion/index.ts';
import { createAdminModule, hasPass, exportData as moderation } from '../modules/admin/index.ts';
import { createProgressModule } from '../modules/progress/index.ts';
import { createNotificationsModule } from '../modules/notifications/index.ts';
import { createSocialModule, exportSocial } from '../modules/social/index.ts';
import { createMediaAccess, createMediaRepository, createMediaRoutes, createNoticeReader, createConfiguredLiveKitProvider,
  type CheckMediaAccess, type MediaProvider } from '../modules/media/index.ts';
import { mergeHandlers } from './mergeHandlers.ts';
import type { config as settings } from '../platform/config.ts';
import { createPool, probe } from '../platform/db.ts';
import { processEvents } from '../platform/events.ts';
import { createRedis } from '../platform/redis.ts';
import { AppError, createPipeline } from '../platform/pipeline.ts';
import { createEmitToUsers, createSocketServer } from '../platform/socket.ts';
import { createTicker } from '../platform/ticker.ts';
import { createLogger, type DestinationStream } from '../platform/logger.ts';
import { slidingWindow } from '../platform/limiter.ts';
import { createApp } from './app.ts';
import { createHall } from './hall.ts';
import { createHallChanges } from './hallChanges.ts';

export function createContainer(config: typeof settings, stream?: DestinationStream, chance: (max: number) => number = randomInt,
  provider: MediaProvider | undefined = createConfiguredLiveKitProvider(config.media)) {
  const logger = createLogger({ level: config.logLevel, stream });
  const { corsOrigin } = config;
  const pool = createPool(config.databaseUrl, config.nodeEnv === 'production', logger);
  const ensureRedis = createRedis(config.redisUrl, logger);
  const hall = createHall(randomUUID(), Date.now);
  // The ports are looked up when a change happens: every module exists by then.
  const hallChanges = createHallChanges({
    hall, logger,
    publicRoom: (id) => rooms.publicRoom(id),
    seatedUsers: async (id) => (await sessions.seatedHolds([id], pool)).map(hold => hold.userId),
    seatedRooms: (id) => sessions.seatedRooms([id]),
    publicNames: (ids) => identity.publicNames(ids),
    mutualIds: (ids, tx) => social.mutualIds(ids, tx),
    bannedAmong: (id, ids) => rooms.bannedAmong(id, ids, pool),
  });
  const checkMediaAccess: CheckMediaAccess = async (socket, roomId, tx) => {
    const { user, isLurker, sessionId } = socket.data;
    const { room, passViewer } = await rooms.requireSocketMember(roomId, user.id, tx, !!isLurker);
    if (passViewer || (isLurker && (room.visibility !== 'public' || room.preview_enabled === false)))
      throw new AppError('READ_ONLY');
    const active = await sessions.lockCurrentSession(roomId, tx);
    if (!active || active !== sessionId) throw new AppError('NOT_IN_ROOM');
    if (!isLurker) {
      const holdId = sessions.holdIdOf(socket);
      if (!holdId || !await sessions.holdMatches(roomId, user.id, holdId, tx)) throw new AppError('NOT_IN_ROOM');
    }
    const role = isLurker ? 'watch' : (await rooms.memberRoles([roomId], tx)).get(roomId)?.get(user.id);
    if (!role) throw new AppError('NOT_IN_ROOM');
    return { sessionId: active, role, revision: room.preview_revision ?? 0 };
  };
  const media = createMediaAccess({
    repo: createMediaRepository(pool), provider, checkAccess: checkMediaAccess,
    now: () => Date.now(), newId: randomUUID,
    recipients: function* (roomId) {
      for (const id of io.sockets.adapter.rooms.get(roomId) ?? []) {
        const tab = io.sockets.sockets.get(id);
        if (tab) yield tab;
      }
    },
    previewConfirmed: (roomId) => sessions.confirmWatchPreview(roomId),
  });
  function disconnectUser(userId: string) {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.user.id !== userId) continue;
      socket.data.revoked = true;
      socket.disconnect(true);
    }
  }
  const identity = createIdentityModule({ logger, pool, config, ensureRedis, renamed: hallChanges.renamed,
    hallVersions: {
      ...hall.preferenceVersions,
      committed(userId, revision, field, shown) {
        hall.preferenceVersions.committed(userId, revision);
        // A signal for a choice nobody can see would point at an anonymous seat.
        if (field === 'visibility' && shown) void hallChanges.visibility(userId);
      },
    },
    appearanceChanged: (id, tx) => sessions.appearanceChanged(id, tx),
    activeTopics: (ids, tx) => rooms.topicsByIds(ids, true, tx),
    account: {
      exporters: {
        groups: (id, tx) => groups.exportUser(id, tx),
        rooms: (id, tx) => rooms.account.exportData(id, tx),
        sessions: (id, tx) => sessions.exportData(id, tx),
        discussion: (id, tx) => discussion.exportData(id, tx),
        moderation,
        progress: (id, tx) => progress.exportData(id, tx),
        notifications: (id, tx) => notifications.exportData(id, tx),
        social: async (id, tx): Promise<object> => {
          const since = (await identity.matchProfiles([id],tx)).get(id)?.suggestSince;
          return exportSocial(id,tx,since ? new Date(since) : null);
        },
      },
      releasers: [
        // First, while the follows are still there.
        (id, tx) => hallChanges.deleting(id, tx),
        (id, tx) => groups.releaseUser(id, tx),
        (id, tx) => rooms.account.release(id, tx),
        (id, tx) => sessions.release(id, tx),
        (id, tx) => discussion.prepareRelease(id, tx),
      ],
      releaseLocked: (id, tx) => discussion.release(id, tx),
      remains: async (id, tx) => await groups.holds(id, tx) || await rooms.account.holds(id, tx),
      disconnect(id) {
        disconnectUser(id);
        hall.forget(id);
      },
    },
  });
  const io = createSocketServer({ corsOrigin, logger, authenticate: identity.authenticateSocket });
  const emitToUsers = createEmitToUsers(io);
  const groups = createGroupsModule({ pool, identity,
    groupFocus: (groupId, from, to, tx) => progress.groupFocus(groupId, from, to, tx),
    clearNoteShares: (groupId, userId, tx) => discussion.clearGroupNoteShares(groupId, userId, tx),
    room: {
      memberLeft: (groupId, userId, tx) => rooms.groupRoom.memberLeft(groupId, userId, tx),
      sync: (group, tx) => rooms.groupRoom.sync(group, tx),
      close: (groupId, tx) => rooms.groupRoom.close(groupId, tx),
    },
    notify: (userIds, groupId) => emitToUsers(userIds, 'group:changed', { groupId }) });
  const rooms = createRoomsModule({
    pool, logger, now: Date.now, hall, authenticateHall: identity.authenticateHall,
    hallChanged: { tables: hall.invalidateTables, room: hallChanges.room, banChanged: hallChanges.banChanged },
    media,
    identity,
    groups,
    hasPass: (userId,roomId,tx) => hasPass(userId,roomId,tx ?? pool),
    reportedContent: (type, id, tx) => discussion.reportedContent(type, id, tx),
    sessions: {
      places: (id, userId, tx) => sessions.places(id, userId, tx),
      startSession: (...args) => sessions.startSession(...args),
      prepareCreate: (...args) => sessions.prepareCreate(...args),
      claim: (...args) => sessions.claim(...args),
      entryConflicts: (...args) => sessions.entryConflicts(...args),
      announce: (id, closed) => sessions.announce(id, closed),
      closeAttendance: (id, userId, tx) => sessions.closeAttendance(id, userId, tx),
      removeSockets: (id, userId, reason, result) => sessions.removeSockets(id, userId, reason, result),
      memberChanged: (id, userId) => sessions.memberChanged(id, userId),
      endSessions: (id, tx) => sessions.endSessions(id, tx),
      openRooms: (userId, tx) => sessions.openRooms(userId, tx),
      longestPresent: (id, userId, tx) => sessions.longestPresent(id, userId, tx),
      livePreview: (id, userId) => sessions.livePreview(id, userId),
      liveRooms: (tx) => sessions.liveRooms(tx),
      studyTimes: (ids, tx) => sessions.studyTimes(ids, tx),
      seatedHolds: (ids, tx) => sessions.seatedHolds(ids, tx),
      seatedRooms: (ids) => sessions.seatedRooms(ids),
      readyHolds: () => sessions.readyHolds(),
      watching: (id, userId) => sessions.watching(id, userId),
    },
    announceClosed: (id, userId, closed) => {
      sessions.announceClosed(id, userId, closed);
      void hallChanges.room(id);
    },
  });
  const sessions = createSessionsModule({ logger, media,
    pool,
    io,
    rooms,
    groups,
    publicProfiles: identity.publicProfiles,
    looks: identity.seatedLooks,
    seatChanged: (roomId, userId, leftPreviewOpen) => void hallChanges.seat(roomId, userId, leftPreviewOpen),
    suspendedIds: identity.suspendedIds,
    roomQuestions: (id, userId) => discussion.roomQuestions(id, userId),
    questionCounts: (id) => discussion.questionCounts(id),
    messagesWithReactions: (id) => discussion.messagesWithReactions(id),
    recentMessages: (id, tx) => discussion.recentMessages(id, tx),
  });
  const discussion = createDiscussionModule({ logger, pool, io, identity, rooms, sessions, groups, emitToUsers });
  const progress = createProgressModule({
    pool, identity, rooms, groups, sessions, discussion, randomInt: chance,
    notifyUser(userId, achievement) {
      emitToUsers([userId], 'achievement:unlocked', achievement);
    },
  });
  const notifications = createNotificationsModule({ pool, identity, groups, rooms, sessions, discussion, emitToUsers });
  const social = createSocialModule({ pool, identity, rooms, sessions, discussion, studyActivity: progress.sharedActivity,
    visibleDesk: progress.visibleDesk, friendsChanged: hallChanges.followChanged, hall, authenticateHall: identity.authenticateHall, logger });
  const eventHandlers = mergeHandlers(progress.eventHandlers, notifications.eventHandlers);
  const ticker = createTicker(logger);
  ticker.add('timer', 1000, sessions.timer);
  ticker.add('attendance', 10_000, async () => {
    await sessions.attendance();
    await rooms.placeTables();
  });
  ticker.add('watch', 1000, sessions.refreshWatch);
  ticker.add('media', 1000, media.reconcile);
  ticker.add('events', 1000, async () => {
    await processEvents(pool, logger, eventHandlers);
    await notifications.deliverBoard();
  });
  const allowMedia = slidingWindow(20, 10_000);
  const allowHall = slidingWindow(30, 10_000);
  const queues = new Set<() => Promise<void>>();
  io.on('connection', (socket) => {
    const check = rooms.roleGuard(socket);
    const hideWatchIdentity = (value: string) => sessions.isWatchTrace(socket) ? undefined : value;
    const socketLogger = logger.child({}, { serializers: { userId: hideWatchIdentity, socketId: hideWatchIdentity } });
    const pipe = createPipeline<Access>(socket, async (level, event) => {
      if (event === 'hall:sync') return;
      if (socket.data.passViewer && level !== 'viewer')
        throw new AppError(event === 'room:preview:set' ? 'NOT_HOST' : 'READ_ONLY');
      if (level !== 'controller') return check(level, event);
      const isController = await sessions.controller(socket.data.roomId!) === socket.data.user.id;
      const code = canSend(level, { isHost: false, isLurker: false, isController });
      if (code) throw new AppError(code, 'Someone else controls the room right now.', 403);
    }, socketLogger);
    pipe.on('hall:sync', 'viewer', ({ scopes }, { user }) =>
      identity.hallPreferences!.read(user.id, () => hall.subscribe(socket, scopes)), allowHall);
    socket.once('disconnect', () => hall.remove(socket));
    pipe.on('media:join', 'viewer', (input) => media.join(socket, input), allowMedia);
    pipe.on('media:source', 'viewer', (input) => media.source(socket, input), allowMedia);
    pipe.on('media:leave', 'viewer', (input) => media.leave(socket, input), allowMedia);
    socket.once('disconnecting', () => media.onTabLeft(socket));
    rooms.registerSocket(pipe);
    sessions.registerSocket(socket, pipe);
    discussion.registerSocket(pipe);
    queues.add(pipe.drain);
    socket.once('disconnect', () => void pipe.drain().then(() => queues.delete(pipe.drain)));
  });
  const app = createApp({ logger,
    allowedOrigin: corsOrigin,
    probe: () => probe(pool),
    authenticate: identity.authenticate,
    authRoutes: identity.authRoutes,
    groupRoutes: [groups.groupRoutes, rooms.groupRoutes, sessions.groupRoutes, discussion.groupRoutes, progress.groupRoutes],
    adminRoutes: createAdminModule(pool,identity,rooms,discussion,sessions,disconnectUser,groups,hallChanges.suspension),
    inviteRoutes: rooms.inviteRoutes,
    reportRoutes: rooms.reportRoutes,
    sessionRoutes: sessions.sessionRoutes,
    roomRoutes: [rooms.roomRoutes, sessions.roomRoutes, discussion.roomRoutes],
    hallRoutes: identity.hallRoutes,
    entryRoutes: sessions.entryRoutes,
    userRoutes: [identity.userRoutes, rooms.userRoutes, progress.userRoutes],
    topicRoutes: rooms.topicRoutes,
    publicShareRoutes: progress.publicShareRoutes,
    notificationRoutes: notifications.notificationRoutes,
    socialRoutes: social.routes,
    roomHallRoutes: rooms.hallRoutes,
    friendRoutes: social.hallRoutes,
    boardRoutes: discussion.boardRoutes,
    noteRoutes: discussion.noteRoutes,
    mediaRoutes: config.media && createMediaRoutes(createNoticeReader(config.media), media.checkRoom),
    postRoutes: discussion.postRoutes,
  });
  return {
    app, io, ticker, logger, eventHandlers, hall,
    rebuildProgress: progress.rebuild,
    async drain() {
      await Promise.all([...queues].map((drain) => drain()));
      await hallChanges.drain();
    },
    async closeStores() {
      await media.drain();
      await identity.close();
      await pool.end();
      await ensureRedis.close?.();
    },
  };
}
