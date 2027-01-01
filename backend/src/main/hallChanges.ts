import type { Database } from '../platform/db.ts';
import { describeError, type Logger } from '../platform/logger.ts';
import type { HallProjection } from '../modules/rooms/index.ts';

type Ports = {
  hall: Pick<HallProjection, 'invalidate'> & { invalidateTables: () => void };
  logger: Logger;
  /** A public, non-group room, open or closed. */
  publicRoom: (roomId: string) => Promise<{ preview: boolean } | undefined>;
  seatedUsers: (roomId: string) => Promise<string[]>;
  seatedRooms: (userId: string) => Promise<string[]>;
  publicNames: (userIds: string[]) => Promise<Map<string, string>>;
  mutualIds: (userIds: string[], tx?: Database) => Promise<string[]>;
  bannedAmong: (roomId: string, userIds: string[]) => Promise<Set<string>>;
};

/** Who has to read the hall again after a change. Nothing here may fail the change itself. */
export function createHallChanges({ hall, logger, publicRoom, seatedUsers, seatedRooms, publicNames, mutualIds, bannedAmong }: Ports) {
  const running = new Set<Promise<void>>();
  function run(work: () => Promise<void>) {
    const done: Promise<void> = work().catch(error => {
      logger.error({ err: describeError(error) }, '[hall changes]');
      // Unverifiable: everybody looks again. Friend answers expire by themselves.
      hall.invalidateTables();
    }).finally(() => running.delete(done));
    running.add(done);
    return done;
  }
  const friendsOf = async (userIds: string[]) => hall.invalidate('friends', await mutualIds(userIds));
  async function friendsAtRoom(roomId: string, userIds: string[]) {
    const friends = await mutualIds(userIds);
    if (!friends.length) return;
    const banned = await bannedAmong(roomId, friends);
    hall.invalidate('friends', friends.filter(id => !banned.has(id)));
  }
  const seatedInPublic = async (userId: string) =>
    (await Promise.all((await seatedRooms(userId)).map(publicRoom))).some(Boolean);

  return {
    async drain() {
      await Promise.all(running);
    },
    /** A seat appeared or went away. */
    seat: (roomId: string, userId: string) => run(async () => {
      const room = await publicRoom(roomId);
      if (!room) return;
      hall.invalidateTables();
      // Friends hear of it only if they could see it: else the signal would point at an anonymous seat.
      if (room.preview && (await publicNames([userId])).has(userId)) await friendsAtRoom(roomId, [userId]);
    }),
    /** A public room was made or closed, or its preview locked or unlocked. */
    room: (roomId: string) => run(async () => {
      if (!await publicRoom(roomId)) return;
      hall.invalidateTables();
      const named = await publicNames(await seatedUsers(roomId));
      if (named.size) await friendsAtRoom(roomId, [...named.keys()]);
    }),
    visibility: (userId: string) => run(async () => {
      if (await seatedInPublic(userId)) hall.invalidateTables();
      await friendsOf([userId]);
    }),
    renamed: (userId: string) => run(async () => {
      if ((await publicNames([userId])).has(userId) && await seatedInPublic(userId)) hall.invalidateTables();
      await friendsOf([userId]);
    }),
    /** Follow, unfollow or remove: the two people themselves. */
    followChanged: async (userIds: string[]) => hall.invalidate('friends', userIds),
    suspension: (userId: string) => run(() => friendsOf([userId])),
    /** Read who to tell before the account is gone; tell them after. */
    async deleting(userId: string, tx: Database) {
      const friends = await mutualIds([userId], tx);
      return () => hall.invalidate('friends', friends);
    },
    banChanged(userId: string) {
      hall.invalidate('tables', [userId]);
      hall.invalidate('friends', [userId]);
    },
  };
}
