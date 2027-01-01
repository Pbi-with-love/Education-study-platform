import type { HallProjection } from '../../../platform/hallRead.ts';
import type { Repository } from '../repositories/repository.ts';
import type { Ports } from './service.ts';

export function createFriends(repo: Pick<Repository, 'transaction'>,
  { identity, rooms }: Pick<Ports, 'identity' | 'rooms'>, hall: Pick<HallProjection, 'projectionStamp'>) {
  return async function friends(me: string) {
    // Stamp first: a change while reading leaves the answer at the old revision.
    const stamp = hall.projectionStamp('friends', me);
    const ids = await repo.transaction(client => client.mutual([me]));
    const hidden = await identity.suspendedIds(ids);
    const profiles = await identity.publicProfiles(ids);
    const tables = await rooms.friendTables(me, ids);
    const list = ids.flatMap(userId => {
      const profile = profiles.get(userId);
      return profile && !hidden.has(userId)
        ? [{ userId, displayName: profile.displayName, table: tables.get(userId) ?? null }] : [];
    });
    list.sort((a, b) => a.displayName.localeCompare(b.displayName) || a.userId.localeCompare(b.userId));
    return { ok: true as const, stamp, friends: list };
  };
}
