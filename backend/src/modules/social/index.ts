import { createRanking } from './services/ranking.ts';
import type { Pool } from '../../platform/db.ts';
import { createBuddies } from './services/buddies.ts';
import { createHttp } from './routes/http.ts';
import { createRepository } from './repositories/repository.ts';
import { createService, type Ports } from './services/service.ts';

export function createSocialModule({pool,...ports}: Ports & { pool: Pool }) {
  const repo = createRepository(pool);
  return { routes: createHttp(createService(repo,ports),createBuddies(repo,ports),createRanking(repo,ports)) };
}

export { exportSocial } from './repositories/repository.ts';
