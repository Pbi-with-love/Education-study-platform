// node tests/outfit.mjs : the page and the Blender scripts must dress and shape people the same way.
import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { dress, shape } from '../src/outfit.js';
const G = JSON.parse(execFileSync('python3', ['golden_outfit.py'], { cwd: fileURLToPath(new URL('../../scripts/', import.meta.url)), maxBuffer: 1e8 }));
for (const [o, parts, swap] of G.outfits) { const d = dress(o); assert.deepEqual(d.parts, parts); assert.deepEqual(d.swap, swap); }
for (const [n, want] of Object.entries(G.shapes)) { const p = new Float32Array(G.points.flatMap(([x, y, z]) => [x, z, -y])); shape(p, n); want.forEach(([x, y, z], i) => { for (const [a, b] of [[p[i * 3], x], [p[i * 3 + 1], z], [p[i * 3 + 2], -y]]) assert.ok(Math.abs(a - b) < 1e-5, `${n} point ${i}`); }); }
console.log('OUTFIT OK', G.outfits.length, 'outfits,', G.points.length, 'points,', Object.keys(G.shapes).length, 'shapes');
