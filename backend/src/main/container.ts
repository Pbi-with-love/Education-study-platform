import { createIdentityModule } from '../modules/identity/index.ts';
import { createRoomRoutes } from '../routes/rooms.ts';
import { createRoomController } from '../controllers/roomController.ts';
import { createRoomService } from '../services/roomService.ts';
import { createRoomRepository } from '../repositories/roomRepository.ts';
import { createUserRoutes } from '../routes/users.ts';
import { createUserController } from '../controllers/userController.ts';
import { createUserService } from '../services/userService.ts';
import { createUserRepository } from '../repositories/userRepository.ts';
import { createTopicRoutes } from '../routes/topics.ts';
import { createTopicController } from '../controllers/topicController.ts';
import { createTopicService } from '../services/topicService.ts';
import { createTopicRepository } from '../repositories/topicRepository.ts';

import type { config as settings } from '../platform/config.ts';
import { createPool, probe } from '../platform/db.ts';
import { createRedis } from '../platform/redis.ts';
import { createApp } from './app.ts';

import { createSocketServer } from '../platform/socket.ts';
import { registerHandlers } from '../socket/index.ts';
import { createRealtimeRepository } from '../repositories/realtimeRepository.ts';
import { createRealtimeService } from '../services/realtimeService.ts';
import { createPomodoroService } from '../services/pomodoroService.ts';

export function createContainer(config: typeof settings) {
  const { corsOrigin } = config;
  const pool = createPool(config.databaseUrl, config.nodeEnv === 'production');
  const identity = createIdentityModule({ pool, config, ensureRedis: createRedis(config.redisUrl) });
  const { authenticate, authRoutes } = identity;
  const room = createRoomService({ repo: createRoomRepository(pool) });
  const user = createUserService({ repo: createUserRepository(pool) });
  const topic = createTopicService({ repo: createTopicRepository(pool) });

  const app = createApp({
    allowedOrigin: corsOrigin,
    probe: () => probe(pool),
    authRoutes,
    roomRoutes: createRoomRoutes(
      authenticate,
      createRoomController(room, (roomId, userId) => sockets.onClosed(roomId, userId)),
    ),
    userRoutes: createUserRoutes(
      identity,
      createUserRepository(pool),
      authenticate,
      createUserController(user),
    ),
    topicRoutes: createTopicRoutes(authenticate, createTopicController(topic)),
  });
  const repo = createRealtimeRepository(pool);
  const realtime = createRealtimeService({ repo });
  const pomodoro = createPomodoroService({ repo, isHost: realtime.isHost });
  const io = createSocketServer({
    corsOrigin,
    authenticate: identity.authenticateSocket,
  });
  const sockets = registerHandlers(io, realtime, pomodoro);
  return { app, io };
}
