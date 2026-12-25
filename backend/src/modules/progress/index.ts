import type { Pool, Database } from '../../platform/db.ts';
import { createProgressRepository } from './repository.ts';
import { createProgressService, type Dependencies } from './service.ts';
import { createUserRoutes, createGroupRoutes } from './http.ts';
export function createProgressModule({ pool, ...deps }: Dependencies & { pool: Pool }) {
  const repo = createProgressRepository(pool);
  const service = createProgressService({ ...deps, repo });
  const { eventHandlers, rebuild } = service;
  const exportData = (userId: string, tx: Database) => repo.within(tx).ownData(userId);
  return { userRoutes: createUserRoutes(service), groupRoutes: createGroupRoutes(service), eventHandlers, rebuild, exportData };
}
