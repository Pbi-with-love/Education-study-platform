import { createIdentityModule } from '../modules/identity/index.ts';
import { canSend, createRoomsModule, type Access } from '../modules/rooms/index.ts';
import { createSessionsModule } from '../modules/sessions/index.ts';
import { createDiscussionModule } from '../modules/discussion/index.ts';
import { createProgressModule } from '../modules/progress/index.ts';
import type { config as settings } from '../platform/config.ts';
import { createPool, probe } from '../platform/db.ts';
import { processEvents } from '../platform/events.ts';
import { createRedis } from '../platform/redis.ts';
import { AppError, createPipeline } from '../platform/pipeline.ts';
import { createSocketServer } from '../platform/socket.ts';
import { createTicker } from '../platform/ticker.ts';
import { createApp } from './app.ts';

export function createContainer(config: typeof settings) {
  const { corsOrigin } = config;
  const pool = createPool(config.databaseUrl, config.nodeEnv === 'production');
  const ensureRedis = createRedis(config.redisUrl);
  const identity = createIdentityModule({ pool, config, ensureRedis,
    activeTopics: (ids, tx) => rooms.topicsByIds(ids, true, tx),
  });
  const io = createSocketServer({ corsOrigin, authenticate: identity.authenticateSocket });
  const rooms = createRoomsModule({
    pool,
    identity,
    reportedContent: (type, id, tx) => discussion.reportedContent(type, id, tx),
    sessions: {
      places: (id, userId, tx) => sessions.places(id, userId, tx),
      startSession: (room, tx) => sessions.startSession(room, tx),
      closeAttendance: (id, userId, tx) => sessions.closeAttendance(id, userId, tx),
      removeSockets: (id, userId, reason, result) => sessions.removeSockets(id, userId, reason, result),
      memberChanged: (id, userId) => sessions.memberChanged(id, userId),
      endSessions: (id, tx) => sessions.endSessions(id, tx),
      livePreview: (id, userId) => sessions.livePreview(id, userId),
      liveRooms: () => sessions.liveRooms(),
    },
    announceClosed: (id, userId, closed) => sessions.announceClosed(id, userId, closed),
  });
  const sessions = createSessionsModule({
    pool,
    io,
    rooms,
    publicProfiles: identity.publicProfiles,
    roomQuestions: (id, userId) => discussion.roomQuestions(id, userId),
    questionCounts: (id) => discussion.questionCounts(id),
    messagesWithReactions: (id) => discussion.messagesWithReactions(id),
    recentMessages: (id, tx) => discussion.recentMessages(id, tx),
  });
  const discussion = createDiscussionModule({ pool, io, identity, rooms, sessions });
  const progress = createProgressModule({
    pool, identity, rooms, sessions, discussion,
    notifyUser(userId, achievement) {
      // shortcut: one server process, use a Socket.IO room per user when a second one runs
      for (const socket of io.sockets.sockets.values())
        if (socket.data.user.id === userId) socket.emit('achievement:unlocked', achievement);
    },
  });
  const ticker = createTicker();
  ticker.add('timer', 1000, sessions.timer);
  ticker.add('attendance', 10_000, sessions.attendance);
  ticker.add('events', 1000, () => processEvents(pool, progress.eventHandlers));
  const queues = new Set<() => Promise<void>>();
  io.on('connection', (socket) => {
    const check = rooms.roleGuard(socket);
    const pipe = createPipeline<Access>(socket, async (level, event) => {
      if (level !== 'controller') return check(level, event);
      const isController = await sessions.controller(socket.data.roomId!) === socket.data.user.id;
      const code = canSend(level, { isHost: false, isLurker: false, isController });
      if (code) throw new AppError(code, 'Someone else controls the room right now.', 403);
    });
    rooms.registerSocket(pipe);
    sessions.registerSocket(socket, pipe);
    discussion.registerSocket(pipe);
    queues.add(pipe.drain);
    socket.once('disconnect', () => void pipe.drain().then(() => queues.delete(pipe.drain)));
  });
  const app = createApp({
    allowedOrigin: corsOrigin,
    probe: () => probe(pool),
    authenticate: identity.authenticate,
    authRoutes: identity.authRoutes,
    inviteRoutes: rooms.inviteRoutes,
    reportRoutes: rooms.reportRoutes,
    sessionRoutes: sessions.sessionRoutes,
    roomRoutes: [rooms.roomRoutes, sessions.roomRoutes, discussion.roomRoutes],
    userRoutes: [identity.userRoutes, rooms.userRoutes, progress.userRoutes],
    topicRoutes: rooms.topicRoutes,
  });
  return {
    app, io, ticker,
    rebuildProgress: progress.rebuild,
    async drain() {
      await Promise.all([...queues].map((drain) => drain()));
    },
    async closeStores() {
      await identity.close();
      await pool.end();
      await ensureRedis.close?.();
    },
  };
}
