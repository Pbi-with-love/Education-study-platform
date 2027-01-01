import type { HallNavigation, HallPlaces, Vec2 } from './types';

import { distanceToSolid } from './tableGeometry';
import type { HallSolid } from './types';

const DEFAULT_RADIUS = 0.24;
const CELL_SIZE = 0.2;

/** Obstacle-aware navigation in Blender floor coordinates. */
export function createHallNavigation(places: Pick<HallPlaces, 'rooms' | 'solids' | 'tall' | 'floor'>): HallNavigation {
  const [GRID_X0, GRID_Y0, maxX, maxY] = places.floor;
  const GRID_W = Math.ceil((maxX - GRID_X0) / CELL_SIZE);
  const GRID_H = Math.ceil((maxY - GRID_Y0) / CELL_SIZE);

  const clearOf = (boxes: readonly HallSolid[], x: number, y: number, radius: number) =>
    places.rooms.some(([x0, y0, x1, y1]) => x > x0 && x < x1 && y > y0 && y < y1) &&
    boxes.every((box) => distanceToSolid(x, y, box) > radius);

  const free = (x: number, y: number, radius = DEFAULT_RADIUS) => clearOf(places.solids, x, y, radius);

  const slide = (p: Vec2, dx: number, dy: number): Vec2 => {
    if (free(p[0] + dx, p[1] + dy)) return [p[0] + dx, p[1] + dy];
    if (free(p[0] + dx, p[1])) return [p[0] + dx, p[1]];
    if (free(p[0], p[1] + dy)) return [p[0], p[1] + dy];
    return p;
  };

  const step = (pos: Vec2, dx: number, dy: number): Vec2 => {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.06));
    let cur: Vec2 = [pos[0], pos[1]];
    for (let i = 0; i < n; i++) {
      cur = slide(cur, dx / n, dy / n);
    }
    return cur;
  };

  const at = (idx: number): Vec2 => [
    GRID_X0 + ((idx % GRID_W) + 0.5) * CELL_SIZE,
    GRID_Y0 + (Math.floor(idx / GRID_W) + 0.5) * CELL_SIZE,
  ];

  const cell = (x: number, y: number): number => {
    const gx = Math.max(0, Math.min(GRID_W - 1, Math.floor((x - GRID_X0) / CELL_SIZE)));
    const gy = Math.max(0, Math.min(GRID_H - 1, Math.floor((y - GRID_Y0) / CELL_SIZE)));
    return gy * GRID_W + gx;
  };

  const open = new Uint8Array(GRID_W * GRID_H);
  for (let i = 0; i < open.length; i++) {
    const [cx, cy] = at(i);
    open[i] = free(cx, cy, DEFAULT_RADIUS + 0.02) ? 1 : 0;
  }

  const near = (idx: number): number => {
    if (open[idx]) return idx;
    const [x, y] = at(idx);
    let best = -1;
    let bestDist = Infinity;
    for (let k = 0; k < open.length; k++) {
      if (!open[k]) continue;
      const [qx, qy] = at(k);
      const dist = (qx - x) ** 2 + (qy - y) ** 2;
      if (dist < bestDist) {
        bestDist = dist;
        best = k;
      }
    }
    return best;
  };

  const clear = (a: Vec2, b: Vec2): boolean => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.08);
    for (let i = 0; i <= n; i++) {
      const t = n === 0 ? 0 : i / n;
      if (!free(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
    }
    return true;
  };

  const path = (from: Vec2, to: Vec2): Vec2[] => {
    const s = near(cell(from[0], from[1]));
    const g = near(cell(to[0], to[1]));
    if (s < 0 || g < 0) return [];

    const toCell = cell(to[0], to[1]);
    const goal: Vec2 = open[toCell] && free(to[0], to[1]) ? [to[0], to[1]] : at(g);
    const total = GRID_W * GRID_H;
    const cost = new Float32Array(total).fill(1e9);
    const prev = new Int32Array(total).fill(-1);
    const done = new Uint8Array(total);
    const queue: Array<[number, number]> = [[0, s]];
    const gx = g % GRID_W;
    const gy = Math.floor(g / GRID_W);

    const heuristic = (idx: number): number => {
      const dx = Math.abs((idx % GRID_W) - gx);
      const dy = Math.abs(Math.floor(idx / GRID_W) - gy);
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
    };

    cost[s] = 0;
    while (queue.length > 0) {
      const top = queue.shift();
      if (!top) break;
      const i = top[1];
      if (i === g) break;
      if (done[i]) continue;
      done[i] = 1;

      const ix = i % GRID_W;
      const iy = Math.floor(i / GRID_W);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = ix + dx;
          const ny = iy + dy;
          if (nx < 0 || ny < 0 || nx >= GRID_W || ny >= GRID_H) continue;
          const k = ny * GRID_W + nx;
          if (!open[k]) continue;
          if (dx !== 0 && dy !== 0 && (!open[i + dx] || !open[i + dy * GRID_W])) continue;

          const nextCost = cost[i] + (dx !== 0 && dy !== 0 ? 1.414 : 1);
          if (nextCost < cost[k]) {
            cost[k] = nextCost;
            prev[k] = i;
            const f = nextCost + heuristic(k);
            let lo = 0;
            let hi = queue.length;
            while (lo < hi) {
              const mid = (lo + hi) >> 1;
              if (queue[mid][0] < f) lo = mid + 1;
              else hi = mid;
            }
            queue.splice(lo, 0, [f, k]);
          }
        }
      }
    }

    if (g !== s && prev[g] < 0) return [];
    const pts: Vec2[] = [goal];
    for (let i = prev[g]; i >= 0 && i !== s; i = prev[i]) {
      pts.push(at(i));
    }
    pts.push([from[0], from[1]]);
    pts.reverse();

    const out: Vec2[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; ) {
      let j = pts.length - 1;
      while (j > i + 1 && !clear(pts[i], pts[j])) {
        j -= 1;
      }
      out.push(pts[j]);
      i = j;
    }
    return out.slice(1);
  };

  const isCameraClear = (x: number, y: number) => clearOf(places.tall, x, y, 0.02);

  return { free, step, path, isCameraClear };
}
