import type { RoomRepository } from '../repositories/repository.ts';
import type { Database } from '../../../platform/db.ts';
import type { GroupRoom } from '../../groups/index.ts';
import { makeSlug, type createListed, type RoomDeps } from './view.ts';

export function createGroupRooms({
  repo,
  sessions,
  groups,
  announceClosed,
  listed,
}: Pick<RoomDeps, 'repo' | 'sessions' | 'groups' | 'announceClosed'> & { listed: ReturnType<typeof createListed> }) {
  async function archiveRoom(client: ReturnType<RoomRepository['within']>, roomId: string, tx: Database) {
    await client.archive(roomId);
    return sessions.endSessions(roomId, tx);
  }

  async function showGroupRoom(userId: string, groupId: string) {
    await groups.requireMember(groupId, userId);
    const row = (await repo.groupRoom(groupId)).rows[0];
    return { ok: true, room: row ? (await listed([row], await sessions.liveRooms()))(row) : null };
  }

  async function openGroupRoom(userId: string, groupId: string) {
    // The group lock makes two calls take turns, and holds the name and owner still.
    const { row, created } = await repo.transaction(async (client, tx) => {
      const group = await groups.lock(groupId, tx);
      await groups.requireMember(groupId, userId, tx);
      const existing = (await client.groupRoom(groupId)).rows[0];
      if (existing) return { row: existing, created: false };
      const inserted = await client.insertRoom(
        group.ownerUserId, group.name, makeSlug(group.name), null, 'focus', 'intermediate', 'private', 12, groupId,
      );
      return { row: inserted.rows[0], created: true };
    });
    return { created, room: (await listed([row], await sessions.liveRooms()))(row) };
  }

  const groupRoom: GroupRoom = {
    async memberLeft(groupId, userId, tx) {
      const client = repo.within(tx);
      const room = (await client.lockGroupRoom(groupId)).rows[0];
      if (!room) return () => {};
      await client.leaveMember(room.id, userId);
      const closed = await sessions.closeAttendance(room.id, userId, tx);
      return () => sessions.removeSockets(room.id, userId, 'left_group', closed);
    },
    async sync({ id, name, ownerUserId }, tx) {
      const client = repo.within(tx);
      const room = (await client.lockGroupRoom(id)).rows[0];
      if (!room) return () => {};
      await client.retitle(room.id, name);
      if (room.host_user_id === ownerUserId) return () => {};
      await client.passOn(room.id, ownerUserId);
      return async () => {
        await sessions.memberChanged(room.id, room.host_user_id);
        await sessions.memberChanged(room.id, ownerUserId);
      };
    },
    async close(groupId, tx) {
      const client = repo.within(tx);
      const room = (await client.lockGroupRoom(groupId)).rows[0];
      if (!room) return () => {};
      const closed = await archiveRoom(client, room.id, tx);
      return () => announceClosed(room.id, room.host_user_id, closed);
    },
  };
  return { archiveRoom, showGroupRoom, openGroupRoom, groupRoom };
}
