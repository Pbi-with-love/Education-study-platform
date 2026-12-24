import { Server, type Socket } from 'socket.io';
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
  closed?: boolean;
};
export type RoomSocket = Socket<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>;
export type RoomServer = Server<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>;

export function createSocketServer({
  corsOrigin,
  authenticate,
}: {
  corsOrigin: string;
  authenticate: (token: string) => Promise<CurrentUser | null>;
}) {
  const io = new Server<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>({
    cors: { origin: corsOrigin, credentials: true },
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Access token is required.'));

      const user = await authenticate(token);
      if (!user) return next(new Error('User not found.'));
      socket.data.user = user;
      return next();
    } catch {
      return next(new Error('Socket authentication failed.'));
    }
  });

  return io;
}
