import type { AnchorId } from '@nexus/contracts';
import { halls } from '../policies/halls.ts';
import type { RoomRepository } from '../repositories/repository.ts';
import type { createListed, RoomDeps } from './view.ts';

const slots = halls.flatMap(({ hall, mapVersion, anchors }) => anchors.map(anchor => ({ hall, mapVersion, anchor })));

export function createHallView({ repo, sessions, identity, listed }: {
  repo: Pick<RoomRepository, 'transaction'>;
  sessions: Pick<RoomDeps['sessions'], 'seatedHolds' | 'seatedRooms' | 'readyHolds' | 'liveRooms'>;
  identity: Pick<RoomDeps['identity'], 'publicNames' | 'seatedLooks'>;
  listed: ReturnType<typeof createListed>;
}) {
  // The one rule of what a viewer may see, for the hall and for friends.
  async function shown(viewerId: string, roomIds: string[]) {
    const { rooms, holds, names, looks } = await repo.transaction(async (client, tx) => {
      const rooms = await client.openToViewer(viewerId, roomIds, slots);
      const holds = await sessions.seatedHolds(rooms.filter(room => room.preview).map(room => room.id), tx);
      const names = await identity.publicNames(holds.map(hold => hold.userId), tx);
      const looks = await identity.seatedLooks([...names.keys()], tx);
      return { rooms, holds, names, looks };
    });
    // Read after the last await: a tab that dropped meanwhile is not shown.
    const ready = sessions.readyHolds();
    return rooms.map(room => ({
      roomId: room.id, title: room.title, anchorId: room.anchor as AnchorId | null,
      seats: holds.filter(hold => hold.roomId === room.id && ready.has(hold.holdId))
        .map(({ userId, seatId }) => ({ userId, seatId, displayName: names.get(userId) ?? null, look: looks.get(userId) ?? null })),
    }));
  }

  return {
    async seating(viewerId: string, roomIds: string[]) {
      const tables = (await shown(viewerId, roomIds)).map(({ roomId, anchorId, seats }) => ({
        roomId, anchorId, seats: seats.map(({ seatId, displayName, look }) => ({ seatId, displayName, look })),
      }));
      return { mapVersion: halls[0].mapVersion, tables };
    },
    // A friend's table is shown only where their name would be.
    async friendTables(viewerId: string, friendIds: string[]) {
      const friends = new Set(friendIds);
      const tables = await shown(viewerId, await sessions.seatedRooms(friendIds));
      return new Map(tables.flatMap(({ roomId, title, seats }) => seats
        .filter(seat => seat.displayName !== null && friends.has(seat.userId))
        .map(seat => [seat.userId, { roomId, title }] as const)));
    },
    async placed(viewerId: string) {
      const rows = await repo.transaction(client => client.placedRooms(viewerId, slots));
      return rows.map(await listed(rows, await sessions.liveRooms()));
    },
  };
}
export type HallView = ReturnType<typeof createHallView>;
