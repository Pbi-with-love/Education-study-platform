import type { Database } from '../../../platform/db.ts';
import { halls, placeRooms } from '../policies/halls.ts';
import type { RoomRepository } from '../repositories/repository.ts';
import type { RoomSessions } from './view.ts';

/** Gives tables to the rooms that should have them. */
export function createPlacement({ repo, sessions, now, changed }: {
  repo: Pick<RoomRepository, 'transaction'>;
  sessions: Pick<RoomSessions, 'studyTimes'>;
  now: () => number;
  changed: () => void;
}) {
  async function plan(client: ReturnType<RoomRepository['within']>, tx: Database, at: number) {
    const eligible = await client.eligibleRooms();
    const tables = await client.hallTables();
    const open = new Set(eligible.map(room => room.id));
    const seated = new Set(tables.map(table => table.roomId));
    // Nobody waits: rooms that may not have a table give it up, and study times stay unread.
    if (eligible.every(room => seated.has(room.id)))
      return { remove: tables.filter(table => !open.has(table.roomId)).map(table => table.roomId), add: [] };
    const times = await sessions.studyTimes([...open], tx);
    return placeRooms({
      rooms: eligible.map(({ id, created_at }) => ({
        id, createdAt: created_at.getTime(), eligible: true,
        ...times.get(id) ?? { lastStayAt: null, live: false, held: false },
      })),
      tables, halls, now: at,
    });
  }

  return async function placeTables() {
    const moved = await repo.transaction(async (client, tx) => {
      await client.lockPlacement();
      const at = now();
      const first = await plan(client, tx, at);
      if (!first.remove.length && !first.add.length) return false;
      // The lock admission takes: nobody sits down in these rooms until the commit.
      await client.lockRooms([...first.remove, ...first.add.map(table => table.roomId)]);
      // A plan that no longer holds is left to the next run.
      if (JSON.stringify(await plan(client, tx, at)) !== JSON.stringify(first)) return false;
      await client.removeTables(first.remove);
      await client.addTables(first.add);
      return true;
    });
    if (moved) changed();
  };
}
