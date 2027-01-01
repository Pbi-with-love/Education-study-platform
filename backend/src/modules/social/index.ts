import { createRanking } from './services/ranking.ts';
import type { Database, Pool } from '../../platform/db.ts';
import { createBuddies } from './services/buddies.ts';
import { createHttp } from './routes/http.ts';
import { createRepository } from './repositories/repository.ts';
import { createService, type Ports } from './services/service.ts';
import { createFriends } from './services/friends.ts';
import { createFriendRoutes } from './routes/hall.http.ts';
import { hallReads, type HallAuthenticate, type HallProjection } from '../../platform/hallRead.ts';
import type { Logger } from '../../platform/logger.ts';

export function createSocialModule({pool,hall,authenticateHall,logger,...ports}: Ports & { pool: Pool;
  hall: HallProjection; authenticateHall: HallAuthenticate; logger: Logger }) {
  const repo = createRepository(pool);
  return {
    routes: createHttp(createService(repo,ports),createBuddies(repo,ports),createRanking(repo,ports)),
    hallRoutes: createFriendRoutes(createFriends(repo,ports,hall), hallReads(hall,authenticateHall,logger)),
    mutualIds: (ids: string[], tx?: Database) => (tx ? repo.within(tx) : repo).mutual(ids),
  };
}

export { exportSocial } from './repositories/repository.ts';
