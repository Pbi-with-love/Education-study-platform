import type {RoomSocket,RoomServer} from '../platform/socket.ts'
export type {RoomSocket,RoomServer,Cycle} from '../platform/socket.ts'
import type { RoomStore } from './roomStore.ts';
import type { RealtimeService } from '../services/realtimeService.ts';

import type { createPomodoroService } from '../services/pomodoroService.ts';
export type HandlerDeps = {
  pomodoro: ReturnType<typeof createPomodoroService>;
  io: RoomServer;
  socket: RoomSocket;
  store: RoomStore;
  realtime: RealtimeService;
};
