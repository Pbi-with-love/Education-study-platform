import type { Pool } from '../../platform/db.ts';
import type { RoomServer } from '../../platform/socket.ts';
import type { Identity } from '../identity/index.ts';
import type { RoomPhase } from '@nexus/contracts';
import type { Pipeline } from '../../platform/pipeline.ts';
import { slidingWindow } from '../../platform/limiter.ts';
import type { Access, Rooms } from '../rooms/index.ts';
import { createDiscussionService } from './service.ts';
import { createDiscussionRepository } from './repository.ts';
import { createRoomRoutes } from './http.ts';
import { registerDiscussion } from './socket.ts';
export function createDiscussionModule({
  pool,
  io,
  identity,
  rooms,
  phase,
}: {
  pool: Pool;
  io: RoomServer;
  identity: Pick<Identity, 'publicProfiles'>;
  rooms: Pick<Rooms, 'roomTitles' | 'publicRoomIds' | 'readAccess'>;
  phase: (roomId: string) => Promise<RoomPhase>;
}) {
  const service = createDiscussionService(createDiscussionRepository(pool), identity, rooms);
  const allowChat = slidingWindow(5, 5000);
  return {
    roomRoutes: createRoomRoutes(service),
    registerSocket: (pipe: Pipeline<Access>) => registerDiscussion(pipe, io, service, phase, allowChat),
    messagesWithReactions: service.messagesWithReactions,
    recentMessages: service.recentMessages,
    countMessages: service.countMessages,
  };
}
export type Discussion = ReturnType<typeof createDiscussionModule>;
