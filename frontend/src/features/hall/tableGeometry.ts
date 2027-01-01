import type { HallBox, HallPlaces, HallSolid, Vec2 } from './types';

export function tableSolids(places: HallPlaces, anchorId: string): HallBox[] {
  const [tx, ty] = places.tables[anchorId];
  return places.solids.filter((solid): solid is HallBox => solid.length === 4 && solid[0] === tx && solid[1] === ty);
}

export function distanceToSolid(px: number, py: number, [x, y, hx, hy]: HallSolid): number {
  const dx = Math.abs(px - x);
  const dy = Math.abs(py - y);
  if (hy === undefined) return Math.max(0, Math.hypot(dx, dy) - hx);
  return Math.hypot(Math.max(0, dx - hx), Math.max(0, dy - hy));
}

export function tableApproaches(solids: readonly HallBox[]): Vec2[] {
  if (solids.length === 0) return [];
  const [x, y] = solids[0];
  const dx = Math.max(...solids.map((solid) => solid[2])) + 0.32;
  const dy = Math.max(...solids.map((solid) => solid[3])) + 0.32;
  return [
    [x - dx, y], [x + dx, y], [x, y - dy], [x, y + dy],
    [x - dx, y - dy / 2], [x + dx, y - dy / 2],
    [x - dx, y + dy / 2], [x + dx, y + dy / 2],
  ];
}
