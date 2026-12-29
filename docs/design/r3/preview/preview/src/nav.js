// Where people can walk, in Blender floor coordinates (x across, y into the hall). Circles against boxes, plus A* for click-to-walk.
export function makeNav(places, plants) {
  const box = (x, y, hx, hy) => [x - hx, y - hy, x + hx, y + hy], R = .24, C = .2, X0 = -5, Y0 = -10.8, W = 64, H = 140;
  const rooms = [[-4.72, -10.45, 4.72, 10.6], [4.72, -10.4, 7.45, 10.4], [-1.9, 10.6, 1.9, 14.5], [-1.3, 14.5, 1.3, 16.6]];
  const solid = [...Object.values(places.tables).flatMap(([x, y]) => [box(x, y, 1.24, .60), box(x, y, 1.0, 1.0)]), ...plants.map(([x, y]) => box(x, y, .24, .24)), ...Array.from({ length: 7 }, (_, i) => box(5, -10.8 + i * 3.6, .27, .27))];
  const inRoom = (x, y) => rooms.some(r => x > r[0] && x < r[2] && y > r[1] && y < r[3]);
  const free = (x, y, r = R) => { if (!inRoom(x, y)) return false; for (const b of solid) { const dx = x - Math.max(b[0], Math.min(b[2], x)), dy = y - Math.max(b[1], Math.min(b[3], y)); if (dx * dx + dy * dy < r * r) return false; } return true; };
  // slide along whatever is in the way
  const slide = (p, dx, dy) => { if (free(p[0] + dx, p[1] + dy)) return [p[0] + dx, p[1] + dy]; if (free(p[0] + dx, p[1])) return [p[0] + dx, p[1]]; if (free(p[0], p[1] + dy)) return [p[0], p[1] + dy]; return p; };
  const step = (p, dx, dy) => { const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / .06)); for (let i = 0; i < n; i++) p = slide(p, dx / n, dy / n); return p; }; // small steps, so a slow frame at full speed cannot jump into or through anything
  const at = i => [X0 + (i % W + .5) * C, Y0 + ((i / W | 0) + .5) * C], cell = (x, y) => Math.max(0, Math.min(H - 1, Math.floor((y - Y0) / C))) * W + Math.max(0, Math.min(W - 1, Math.floor((x - X0) / C))), open = new Uint8Array(W * H).map((_, i) => free(...at(i), R + .02) ? 1 : 0);
  const near = i => { if (open[i]) return i; const [x, y] = at(i); let b = -1, d = 1e9; for (let k = 0; k < open.length; k++) if (open[k]) { const q = at(k), e = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (e < d) d = e, b = k; } return b; };
  const clear = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .08); for (let i = 0; i <= n; i++) if (!free(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) return false; return true; };
  function path(from, to) {
    const s = near(cell(...from)), g = near(cell(...to)), goal = open[cell(...to)] && free(...to) ? to : at(g), cost = new Float32Array(W * H).fill(1e9), prev = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H), q = [[0, s]], h = i => { const dx = Math.abs(i % W - g % W), dy = Math.abs((i / W | 0) - (g / W | 0)); return Math.max(dx, dy) + .414 * Math.min(dx, dy); }; cost[s] = 0;
    while (q.length) { // shortcut: a sorted array as the queue, fine for 9,000 cells; use a heap for a bigger hall
      const [, i] = q.shift(); if (i === g) break; if (done[i]) continue; done[i] = 1;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = i % W + dx, y = (i / W | 0) + dy, k = y * W + x; if ((!dx && !dy) || x < 0 || y < 0 || x >= W || y >= H || !open[k] || (dx && dy && (!open[i + dx] || !open[i + dy * W]))) continue;
        const c = cost[i] + (dx && dy ? 1.414 : 1); if (c < cost[k]) { cost[k] = c; prev[k] = i; const f = c + h(k); let a = 0, b = q.length; while (a < b) { const m = a + b >> 1; q[m][0] < f ? a = m + 1 : b = m; } q.splice(a, 0, [f, k]); }
      }
    }
    if (g !== s && prev[g] < 0) return []; const pts = [goal]; for (let i = prev[g]; i >= 0 && i !== s; i = prev[i]) pts.push(at(i)); pts.push(from); pts.reverse();
    const out = [pts[0]]; for (let i = 0; i < pts.length - 1;) { let j = pts.length - 1; while (j > i + 1 && !clear(pts[i], pts[j])) j--; out.push(pts[j]); i = j; } return out.slice(1);
  }
  return { free, step, path };
}
