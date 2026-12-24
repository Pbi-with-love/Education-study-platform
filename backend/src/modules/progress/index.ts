import type { Pool } from '../../platform/db.ts';
import { createProgressRepository } from './repository.ts';
import { createProgressService, type Dependencies } from './service.ts';
import { createUserRoutes } from './http.ts';
export function createProgressModule({ pool, ...deps }: Dependencies & { pool: Pool }) {
  const service = createProgressService({ ...deps, repo: createProgressRepository(pool) });
  return { userRoutes: createUserRoutes(service), unlockRoomMilestone: service.unlockRoomMilestone };
}
