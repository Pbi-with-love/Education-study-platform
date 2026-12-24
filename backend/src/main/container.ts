import { createIdentityModule } from '../modules/identity/index.ts';
import { createRoomsModule, canSend, type Access } from '../modules/rooms/index.ts';
import { createSessionsModule } from '../modules/sessions/index.ts';
import { createDiscussionModule } from '../modules/discussion/index.ts';
import { createProgressModule } from '../modules/progress/index.ts';
import type { config as settings } from '../platform/config.ts';
import { createPool, probe } from '../platform/db.ts';
import { createRedis } from '../platform/redis.ts';
import { createPipeline, AppError } from '../platform/pipeline.ts';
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
      startSession: (room, tx) => sessions.startSession(room, tx),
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
    const pipe = createPipeline<Access>(socket, async (level, event) => {
      const { roomId, user, isLurker } = socket.data;
      const isHost = level === 'host' && !!roomId && (await rooms.isHost(roomId, user.id));
      const code = canSend(level, { isHost, isLurker: !!isLurker });
      if (!code) return;
      const error = new AppError(
        code,
        event === 'room:close' && code === 'NOT_HOST'
          ? 'Only the room creator can close this room.'
          : undefined,
      );
      if (event === 'room:close' && roomId) {
        socket.emit('room:close:error', { roomId, message: error.message });
      }
      throw error;
    });
    rooms.registerSocket(pipe);
    sessions.registerSocket(socket, pipe);
    discussion.registerSocket(pipe);
  });
  const app = createApp({
    allowedOrigin: corsOrigin,
    probe: () => probe(pool),
    authenticate: identity.authenticate,
    authRoutes: identity.authRoutes,
    roomRoutes: [rooms.roomRoutes, sessions.roomRoutes, discussion.roomRoutes],
    userRoutes: [identity.userRoutes, rooms.userRoutes, progress.userRoutes],
    topicRoutes: rooms.topicRoutes,
  });
  return { app, io };
}
