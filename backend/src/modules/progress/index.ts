import type { Pool, Database } from '../../platform/db.ts';
import { createProgressRepository } from './repository.ts';
import { createProgressService, type Dependencies } from './service.ts';
import { createUserRoutes, createGroupRoutes } from './http.ts';
import { createShareService } from './shares.ts';
import { createShareRoutes, createPublicShareRoutes } from './shares.http.ts';
export function createProgressModule({ pool, ...deps }: Dependencies & { pool: Pool }) {
  const repo = createProgressRepository(pool);
  const service = createProgressService({ ...deps, repo });
  const { eventHandlers, rebuild } = service;
  const shares = createShareService({ repo, identity: deps.identity,
    metrics: (userId) => service.getUserMetrics(userId, 1) });
  const exportData = (userId: string, tx: Database) => repo.within(tx).ownData(userId);
  const groupFocus = async (groupId: string, from: Date, to: Date, tx?: Database) =>
    (await (tx ? repo.within(tx) : repo).groupFocus(groupId, from, to)).rows;
  const userRoutes = createUserRoutes(service).use(createShareRoutes(shares));
  return { sharedActivity: repo.sharedActivity, visibleDesk: service.visibleDesk, groupFocus, userRoutes, publicShareRoutes: createPublicShareRoutes(shares), groupRoutes: createGroupRoutes(service), eventHandlers, rebuild, exportData };
}
