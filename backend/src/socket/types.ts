import type { ClientToServerEvents, ServerToClientEvents } from '@nexus/contracts';
import type { Server, Socket } from 'socket.io';
import type { AuthRow } from '../repositories/authRepository.ts';
import type { RoomStore } from './roomStore.ts';
import type { RealtimeService } from '../services/realtimeService.ts';

export type Cycle = Parameters<ClientToServerEvents['pomodoro:start']>[0];
export type Data = { user: AuthRow; roomId?: string | null; sessionId?: string | null; isLurker?: boolean };
export type RoomSocket = Socket<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>;
export type RoomServer = Server<ClientToServerEvents, ServerToClientEvents, ServerToClientEvents, Data>;
import type { createPomodoroService } from '../services/pomodoroService.ts';
export type HandlerDeps = {
  pomodoro: ReturnType<typeof createPomodoroService>;
  io: RoomServer;
  socket: RoomSocket;
  store: RoomStore;
  realtime: RealtimeService;
};
