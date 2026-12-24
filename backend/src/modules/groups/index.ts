import type { Database, Pool } from '../../platform/db.ts';
import { createHttp } from './http.ts';
import { createGroupRepository } from './repository.ts';
import { createGroupService, type GroupPorts } from './service.ts';

export function createGroupsModule({ pool, ...ports }: GroupPorts & { pool: Pool }) {
  const repo = createGroupRepository(pool);
  const service = createGroupService({ repo, ...ports });
  const client = (tx?: Database) => tx ? repo.within(tx) : repo;
  return {
    groupRoutes: createHttp(service),
    async isMember(groupId: string, userId: string, tx?: Database) {
      return !!(await client(tx).isMember(groupId, userId)).rowCount;
    },
    async members(groupId: string, tx?: Database) {
      return (await client(tx).members(groupId)).map(({ userId, joinedAt }) => ({ userId, joinedAt }));
    },
    releaseUser: service.releaseUser,
    exportUser: service.exportUser,
    // Whether an account deletion still has something to release here.
    async holds(userId: string, tx: Database) {
      return !!(await repo.within(tx).belongsAnywhere(userId)).rowCount;
    },
  };
}
