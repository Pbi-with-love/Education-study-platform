import type { Database, Pool } from '../../platform/db.ts';
import { createChallengeService, type GroupFocus } from './services/challenges.ts';
import { createHttp } from './routes/http.ts';
import { createGroupRepository } from './repositories/repository.ts';
import { createGroupService, type GroupPorts } from './services/service.ts';
export type { GroupRoom } from './services/service.ts';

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
    // The groups among these that the person may see: as a member or invited.
    async placesFor(userId: string, groupIds: string[], tx?: Database) {
      const rows = groupIds.length ? (await client(tx).places(userId, groupIds)).rows : [];
      return new Map(rows.map(row => [row.id, row]));
    },
    // Null: the one who invited is deleted. Undefined: there is no invitation.
    async inviter(groupId: string, userId: string, tx?: Database) {
      return (await client(tx).inviter(groupId, userId)).rows[0]?.invitedBy;
    },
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
