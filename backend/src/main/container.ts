import { createAuthRoutes } from '../routes/auth.ts';
import { createAuthController } from '../controllers/authController.ts';
import { createAuthService } from '../services/authService.ts';
import { createAuthRepository } from '../repositories/authRepository.ts';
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
import { createTokens } from '../lib/auth.ts';
import { createApp } from './app.ts';
import { createAuthenticate } from '../middleware/authenticate.ts';

import { createSocketServer } from '../platform/socket.ts';
import { registerHandlers } from '../socket/index.ts';
import { createRealtimeRepository } from '../repositories/realtimeRepository.ts';
import { createRealtimeService } from '../services/realtimeService.ts';
import { createPomodoroService } from '../services/pomodoroService.ts';

export function createContainer(config: typeof settings) {
  const { corsOrigin } = config;
  const pool = createPool(config.databaseUrl, config.nodeEnv === 'production');
  const tokens = createTokens({ config, ensureRedis: createRedis(config.redisUrl) });
  const auth = createAuthService({ repo: createAuthRepository(pool), tokens });
  const room = createRoomService({ repo: createRoomRepository(pool) });
  const user = createUserService({ repo: createUserRepository(pool) });
  const topic = createTopicService({ repo: createTopicRepository(pool) });

  const authenticate = createAuthenticate(auth);
  const app = createApp({
    allowedOrigin: corsOrigin,
    probe: () => probe(pool),
    authRoutes: createAuthRoutes(authenticate, createAuthController(auth)),
    roomRoutes: createRoomRoutes(
      authenticate,
      createRoomController(room, (roomId, userId) => sockets.onClosed(roomId, userId)),
    ),
    userRoutes: createUserRoutes(authenticate, createUserController(user)),
    topicRoutes: createTopicRoutes(authenticate, createTopicController(topic)),
  });
  const repo = createRealtimeRepository(pool);
  const realtime = createRealtimeService({ repo });
  const pomodoro = createPomodoroService({ repo, isHost: realtime.isHost });
  const io = createSocketServer({
    corsOrigin,
    authenticate: (token) => realtime.loadSocketUser(tokens.verifyAccessToken(token).sub),
  });
  const sockets = registerHandlers(io, realtime, pomodoro);
  return { app, io };
}
