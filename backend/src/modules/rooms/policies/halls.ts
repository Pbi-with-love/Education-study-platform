import { anchorIdSchema } from '@nexus/contracts';

export type Hall = { hall: string; mapVersion: number; anchors: readonly string[] };
/** The only place that names a hall and its tables. */
export const halls = [{ hall: 'library', mapVersion: 2, anchors: anchorIdSchema.options }] as const satisfies Hall[];

export type Table = { roomId: string; hall: string; mapVersion: number; anchor: string };
export type PlacementRoom = {
  id: string;
  createdAt: number;
  eligible: boolean;
  /** End of the last confirmed stay. */
  lastStayAt: number | null;
  /** A confirmed stay is running. */
  live: boolean;
  /** Any live hold, pending ones too. */
  held: boolean;
};
const activeFor = 7 * 86_400_000;
const slot = (table: { hall: string; mapVersion: number; anchor: string }) =>
  `${table.hall}/${table.mapVersion}/${table.anchor}`;

/** Which tables are given up and which are handed out. */
export function placeRooms({ rooms, tables, halls, now }: {
  rooms: PlacementRoom[]; tables: Table[]; halls: readonly Hall[]; now: number;
}) {
  const studied = (room: PlacementRoom) => room.live ? now : Math.max(room.lastStayAt ?? 0, room.createdAt);
  const active = (room: PlacementRoom) => studied(room) >= now - activeFor;
  const byId = (a: PlacementRoom, b: PlacementRoom) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);
  const slots = halls.flatMap(({ hall, mapVersion, anchors }) => anchors.map(anchor => ({ hall, mapVersion, anchor })));
  const configured = new Set(slots.map(slot));
  const known = new Map(rooms.map(room => [room.id, room]));

  const kept = tables.filter(table => known.get(table.roomId)?.eligible && configured.has(slot(table)));
  const remove = tables.filter(table => !kept.includes(table)).map(table => table.roomId);
  const taken = new Set(kept.map(slot));
  const free = slots.filter(table => !taken.has(slot(table)));
  const placed = new Set(kept.map(table => table.roomId));
  const waiting = rooms.filter(room => room.eligible && !placed.has(room.id))
    .sort((a, b) => studied(b) - studied(a) || byId(a, b));
  const yielding = kept.map(table => ({ table, room: known.get(table.roomId)! }))
    .filter(({ room }) => !active(room) && !room.held)
    .sort((a, b) => studied(a.room) - studied(b.room) || byId(a.room, b.room));

  const add: Table[] = [];
  for (const room of waiting) {
    let next = free.shift();
    if (!next && active(room)) {
      const loser = yielding.shift();
      if (loser) {
        remove.push(loser.table.roomId);
        next = loser.table;
      }
    }
    if (next) add.push({ roomId: room.id, hall: next.hall, mapVersion: next.mapVersion, anchor: next.anchor });
  }
  return { remove, add };
}
