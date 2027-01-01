import type { HallBox, HallPlaces, Vec2 } from './types';

export function tableSolids(places: HallPlaces, anchorId: string): HallBox[] {
  const [tx, ty] = places.tables[anchorId];
  return places.solids.filter(([x, y]) => x === tx && y === ty);
}

export function distanceToSolid(px: number, py: number, [x, y, hx, hy]: HallBox): number {
  return Math.hypot(Math.max(0, Math.abs(px - x) - hx), Math.max(0, Math.abs(py - y) - hy));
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
