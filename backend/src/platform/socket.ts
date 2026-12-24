import { Server, type Socket } from 'socket.io';
import type { CurrentUser } from './currentUser.ts';
import type { ClientToServerEvents, ServerToClientEvents } from '@nexus/contracts';

export function guard<K extends keyof ClientToServerEvents>(
  event: K,
  handle: (data: Parameters<ClientToServerEvents[K]>[0]) => Promise<void>,
) {
  return (data: Parameters<ClientToServerEvents[K]>[0]) => {
    handle(data).catch((error) => console.error(`[socket ${event}]`, error));
  };
}
export type Cycle = Parameters<ClientToServerEvents['pomodoro:start']>[0];
export type Data = {
  user: CurrentUser;
  roomId?: string | null;
  sessionId?: string | null;
  isLurker?: boolean;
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
