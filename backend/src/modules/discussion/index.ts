import type { Pool } from '../../platform/db.ts';
import type { RoomSocket, RoomServer } from '../../platform/socket.ts';
import type { Identity } from '../identity/index.ts';
import type { Rooms } from '../rooms/index.ts';
import { createDiscussionService } from './service.ts';
import { createDiscussionRepository } from './repository.ts';
import { createRoomRoutes } from './http.ts';
import { registerDiscussion } from './socket.ts';
export function createDiscussionModule({
  pool,
  io,
  identity,
  rooms,
}: {
  pool: Pool;
  io: RoomServer;
  identity: Pick<Identity, 'publicProfiles'>;
  rooms: Pick<Rooms, 'roomTitles'>;
}) {
  const service = createDiscussionService(createDiscussionRepository(pool), identity, rooms);
  return {
    roomRoutes: createRoomRoutes(service),
    registerSocket: (socket: RoomSocket) => registerDiscussion(socket, io, service),
    recentMessages: service.recentMessages,
    countMessages: service.countMessages,
  };
}
export type Discussion = ReturnType<typeof createDiscussionModule>;
