import type { ClientToServerEvents, ServerToClientEvents } from '@nexus/contracts';
import { registerRoom } from './handlers/room.ts';
import { registerPresence } from './handlers/presence.ts';
import { registerChat } from './handlers/chat.ts';
import { registerReactions } from './handlers/reactions.ts';
import { registerPomodoro } from './handlers/pomodoro.ts';
import { registerSignaling } from './handlers/signaling.ts';
import { Server } from 'socket.io';
import type { Server as HttpServer } from 'node:http';
import type { Data, HandlerDeps } from './types.ts';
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
  const io = new Server<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>(httpServer, {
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

  function onClosed(roomId: string, closedByUserId: string) {
    io.to(roomId).emit('room:closed', {
      roomId,
      closedByUserId,
      message: 'The room host has closed this room.',
    });
    for (const id of io.sockets.adapter.rooms.get(roomId) ?? []) {
      const member = io.sockets.sockets.get(id);
      if (!member) continue;
      member.leave(roomId);
      if (member.data.roomId === roomId) {
        member.data.roomId = null;
        member.data.sessionId = null;
      }
    }
    store.cleanupRoom(roomId);
  }

  io.on('connection', (socket) => {
    const deps = { socket, io, realtime, pomodoro, store };
    registerRoom(deps, onClosed);
    registerPresence(deps);
    registerChat(deps);
    registerReactions(deps);
    registerPomodoro(deps);
    registerSignaling(deps);
  });
  return { io, onClosed };
}
