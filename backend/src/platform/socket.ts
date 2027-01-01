import { Server, type Socket } from 'socket.io';
import { AppError } from './appError.ts';
import jwt from 'jsonwebtoken';
import { describeError, type Logger } from './logger.ts';
import type { CurrentUser } from './currentUser.ts';
import type { Participant, ClientToServerEvents, ServerToClientEvents } from '@nexus/contracts';

export type Cycle = Parameters<ClientToServerEvents['pomodoro:start']>[0];
export type Data = {
  user: CurrentUser;
  roomId?: string | null;
  sessionId?: string | null;
  isLurker?: boolean;
  participant?: Participant;
  ready?: boolean;
  roomVisit?: object;
  closed?: boolean;
  revoked?: boolean;
  passViewer?: boolean;
};
export type RoomSocket = Socket<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>;
export type RoomServer = Server<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>;

export function createSocketServer({
  corsOrigin,
  authenticate,
  logger,
}: {
  logger?: Logger;
  corsOrigin: string;
  authenticate: (token: string) => Promise<CurrentUser | null>;
}) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>({
    cors: { origin: corsOrigin, credentials: true },
  });

  io.use(async (socket, next) => {
    const start = performance.now();
    const line = (code: string) =>
      ({ event: 'connect', eventId: crypto.randomUUID(), socketId: socket.id, ms: performance.now() - start, code });
    function refuse(reason: string, error?: unknown) {
      const expected = error === undefined || error instanceof jwt.JsonWebTokenError;
      const fields = line(expected ? 'UNAUTHENTICATED' : 'INTERNAL');
      if (expected) logger?.info(fields);
      else logger?.error({ ...fields, err: describeError(error) }, '[socket connect]');
      next(new Error(reason));
    }
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return refuse('Access token is required.');

      const user = await authenticate(token);
      if (!user) return refuse('User not found.');
      socket.data.user = user;
      return next();
    } catch (error) {
      if (error instanceof AppError && error.code === 'SUSPENDED') {
        logger?.info(line(error.code));
        return next(Object.assign(new Error(error.message), { data: { code: error.code, until: error.until } }));
      }
      return refuse('Socket authentication failed.', error);
    }
  });

  // One room per user, so that a message reaches all their tabs, in a study room or not.
  io.on('connection', (socket) => void socket.join(userRoom(socket.data.user.id)));

  return io;
}

const userRoom = (userId: string) => 'user:' + userId;

export function createEmitToUsers(io: RoomServer) {
  return function emitToUsers<E extends keyof ServerToClientEvents>(
    userIds: string[], event: E, ...payload: Parameters<ServerToClientEvents[E]>
  ) {
    // Socket.IO reads an empty list of rooms as "everybody".
    if (userIds.length) io.to(userIds.map(userRoom)).emit(event, ...payload);
  };
}
