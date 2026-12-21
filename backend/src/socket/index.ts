import { registerRoom } from './handlers/room.ts';
import { registerPresence } from './handlers/presence.ts';
import { registerChat } from './handlers/chat.ts';
import { registerReactions } from './handlers/reactions.ts';
import { registerPomodoro } from './handlers/pomodoro.ts';
import { registerSignaling } from './handlers/signaling.ts';
import { Server } from 'socket.io';
import type { Server as HttpServer } from 'node:http';
import type { Incoming, Outgoing, Data, HandlerDeps } from './types.ts';
import { createRoomStore } from './roomStore.ts';
import type { RealtimeService } from '../services/realtimeService.ts';
import type { Tokens } from '../lib/auth.ts';
export function createSocketServer(
  httpServer: HttpServer,
  {
    corsOrigin,
    realtime,
    pomodoro,
    verifyAccessToken,
  }: {
    corsOrigin: string;
    realtime: RealtimeService;
    pomodoro: HandlerDeps['pomodoro'];
    verifyAccessToken: Tokens['verifyAccessToken'];
  },
) {
  const store = createRoomStore();
  const io = new Server<Incoming, Outgoing, Outgoing, Data>(httpServer, {
    cors: { origin: corsOrigin, credentials: true },
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Access token is required.'));

      const payload = verifyAccessToken(token);
      const user = await realtime.loadSocketUser(payload.sub);

      if (!user) return next(new Error('User not found.'));
      socket.data.user = user;
      return next();
    } catch (_) {
      return next(new Error('Socket authentication failed.'));
    }
  });

  io.on('connection', (socket) => {
    const deps = { socket, io, realtime, pomodoro, store };
    registerRoom(deps);
    registerPresence(deps);
    registerChat(deps);
    registerReactions(deps);
    registerPomodoro(deps);
    registerSignaling(deps);
  });
  return io;
}
