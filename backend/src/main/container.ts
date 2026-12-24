import { createIdentityModule } from '../modules/identity/index.ts';
import { createRoomsModule, type Access } from '../modules/rooms/index.ts';
import { createSessionsModule } from '../modules/sessions/index.ts';
import { createDiscussionModule } from '../modules/discussion/index.ts';
import { createProgressModule } from '../modules/progress/index.ts';
import type { config as settings } from '../platform/config.ts';
import { createPool, probe } from '../platform/db.ts';
import { createRedis } from '../platform/redis.ts';
import { createPipeline } from '../platform/pipeline.ts';
import { createSocketServer } from '../platform/socket.ts';
import { createApp } from './app.ts';

export function createContainer(config: typeof settings) {
  const { corsOrigin } = config;
  const pool = createPool(config.databaseUrl, config.nodeEnv === 'production');
  const identity = createIdentityModule({ pool, config, ensureRedis: createRedis(config.redisUrl) });
  const io = createSocketServer({ corsOrigin, authenticate: identity.authenticateSocket });
  const rooms = createRoomsModule({
    pool,
    identity,
    sessions: {
      places: (id, userId, tx) => sessions.places(id, userId, tx),
      startSession: (room, tx) => sessions.startSession(room, tx),
      closeAttendance: (id, userId, tx) => sessions.closeAttendance(id, userId, tx),
      removeSockets: (id, userId, reason) => sessions.removeSockets(id, userId, reason),
      endSessions: (id, tx) => sessions.endSessions(id, tx),
      busyRoomIds: () => sessions.busyRoomIds(),
      liveSessions: (ids) => sessions.liveSessions(ids),
    },
    announceClosed: (id, userId) => sessions.announceClosed(id, userId),
  });
  const sessions = createSessionsModule({
    pool,
    io,
    rooms,
    recentMessages: (id, tx) => discussion.recentMessages(id, tx),
    unlockRoomMilestone: (id, tx) => progress.unlockRoomMilestone(id, tx),
  });
  const discussion = createDiscussionModule({ pool, io, identity, rooms, phase: sessions.phase });
  const progress = createProgressModule({ pool, identity, rooms, sessions, discussion });
  io.on('connection', (socket) => {
    const pipe = createPipeline<Access>(socket, rooms.roleGuard(socket));
    rooms.registerSocket(pipe);
    sessions.registerSocket(socket, pipe);
    discussion.registerSocket(pipe);
  });
  const app = createApp({
    allowedOrigin: corsOrigin,
    probe: () => probe(pool),
    authenticate: identity.authenticate,
    authRoutes: identity.authRoutes,
    inviteRoutes: rooms.inviteRoutes,
    roomRoutes: [rooms.roomRoutes, sessions.roomRoutes, discussion.roomRoutes],
    userRoutes: [identity.userRoutes, rooms.userRoutes, progress.userRoutes],
    topicRoutes: rooms.topicRoutes,
  });
  return { app, io };
}
