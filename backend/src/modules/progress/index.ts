import type { Pool, Database } from '../../platform/db.ts';
import { createProgressRepository } from './repository.ts';
import { createProgressService, type Dependencies } from './service.ts';
import { createUserRoutes, createGroupRoutes } from './http.ts';
export function createProgressModule({ pool, ...deps }: Dependencies & { pool: Pool }) {
  const repo = createProgressRepository(pool);
  const service = createProgressService({ ...deps, repo });
  const { eventHandlers, rebuild } = service;
  const exportData = (userId: string, tx: Database) => repo.within(tx).ownData(userId);
  const groupFocus = async (groupId: string, from: Date, to: Date, tx?: Database) =>
    (await (tx ? repo.within(tx) : repo).groupFocus(groupId, from, to)).rows;
  return { groupFocus, userRoutes: createUserRoutes(service), groupRoutes: createGroupRoutes(service), eventHandlers, rebuild, exportData };
}
