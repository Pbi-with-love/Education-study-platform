import type { Database, Pool } from '../../platform/db.ts';
import { createChallengeService, type GroupFocus } from './challenges.ts';
import { createHttp } from './http.ts';
import { createGroupRepository } from './repository.ts';
import { createGroupService, type GroupPorts } from './service.ts';
export type { GroupRoom } from './service.ts';

export type Groups = ReturnType<typeof createGroupsModule>;
export function createGroupsModule({ pool, groupFocus, ...ports }: GroupPorts & { pool: Pool; groupFocus: GroupFocus }) {
  const repo = createGroupRepository(pool);
  const service = createGroupService({ repo, ...ports });
  const challenges = createChallengeService({ repo, groups: service, groupFocus, notify: ports.notify });
  const client = (tx?: Database) => tx ? repo.within(tx) : repo;
  return {
    groupRoutes: createHttp(service, challenges),
    async isMember(groupId: string, userId: string, tx?: Database) {
      return !!(await client(tx).isMember(groupId, userId)).rowCount;
    },
    async members(groupId: string, tx?: Database) {
      return (await client(tx).members(groupId)).map(({ userId, joinedAt }) => ({ userId, joinedAt }));
    },
    releaseUser: service.releaseUser,
    requireMember: service.requireMember,
    // Holds off every change of the group until the transaction ends.
    async lock(groupId: string, tx: Database) {
      return (await repo.within(tx).lockGroup(groupId)).rows[0];
    },
    async group(groupId: string, tx?: Database) {
      return (await client(tx).group(groupId)).rows[0];
    },
    exportUser: service.exportUser,
    // Whether an account deletion still has something to release here.
    async holds(userId: string, tx: Database) {
      return !!(await repo.within(tx).belongsAnywhere(userId)).rowCount;
    },
  };
}
