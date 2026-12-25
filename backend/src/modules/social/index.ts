import { createRanking } from './ranking.ts';
import type { Pool } from '../../platform/db.ts';
import { createBuddies } from './buddies.ts';
import { createHttp } from './http.ts';
import { createRepository } from './repository.ts';
import { createService, type Ports } from './service.ts';

export function createSocialModule({pool,...ports}: Ports & { pool: Pool }) {
  const repo = createRepository(pool);
  return { routes: createHttp(createService(repo,ports),createBuddies(repo,ports),createRanking(repo,ports)) };
}

export { exportSocial } from './repository.ts';
