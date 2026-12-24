import { createRoomsModule } from '../modules/rooms/index.ts';
import { createSessionsModule } from '../modules/sessions/index.ts';
import { registerChat } from '../socket/handlers/chat.ts';
import { registerReactions } from '../socket/handlers/reactions.ts';
import { createIdentityModule } from '../modules/identity/index.ts';
import { createRoomRoutes } from '../routes/rooms.ts';
import { createRoomService } from '../services/roomService.ts';
import { createRoomRepository } from '../repositories/roomRepository.ts';
import { createUserRoutes } from '../routes/users.ts';
import { createUserController } from '../controllers/userController.ts';
import { createUserService } from '../services/userService.ts';
import { createUserRepository } from '../repositories/userRepository.ts';

import type { config as settings } from '../platform/config.ts';
import { createPool, probe } from '../platform/db.ts';
import { createRedis } from '../platform/redis.ts';
import { createApp } from './app.ts';

import { createSocketServer } from '../platform/socket.ts';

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
    recentMessages: (id, tx) => legacy.recentMessages(id, tx),
    unlockRoomMilestone: (id, tx) => legacy.unlockRoomMilestone(id, tx),
  });
  const legacy = createRoomService(createRoomRepository(pool));
  const userRepo = createUserRepository(pool);
  const user = createUserService({ repo: userRepo });
  io.on('connection', (socket) => {
    rooms.registerSocket(socket);
    sessions.registerSocket(socket);
    registerChat({ socket, io, realtime: legacy });
    registerReactions({ socket, io, realtime: legacy });
  });
  const app = createApp({
    allowedOrigin: corsOrigin,
    probe: () => probe(pool),
    authenticate: identity.authenticate,
    authRoutes: identity.authRoutes,
    roomRoutes: [rooms.roomRoutes, sessions.roomRoutes, createRoomRoutes(legacy)],
    userRoutes: [
      identity.userRoutes,
      rooms.userRoutes,
      createUserRoutes(identity, userRepo, createUserController(user)),
    ],
    topicRoutes: rooms.topicRoutes,
  });
  return { app, io };
}
