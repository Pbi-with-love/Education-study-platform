// Outfit data -> parts, recolours and body shape. Same rules as scripts/nx/cast.py; tests/outfit.mjs compares the two.
// An outfit always keeps its ordinary clothes; `set` (a skin) with `way` (colourway) and `cut` goes over them, so taking the skin off brings them back.
import { WARD } from './wardrobe.js';
export { WARD };
export const SHAPES = { Slim: { w: -.07, d: -.09, arm: -.09, leg: -.06, tall: .97 }, Regular: { w: 0, d: 0, arm: 0, leg: 0, tall: 1 }, Broad: { w: .10, d: .17, arm: .11, leg: .09, tall: 1.02 } };
export const SHAPED = /Top_|Bottom_|Skin_|Acc_Backpack/;
export const OPTIONS = {
  skin: [1, 2, 3, 4, 5], face: ['A', 'B', 'C'], body: ['Slim', 'Regular', 'Broad'], hair: Object.keys(WARD.hair), hairColor: Object.keys(WARD.hairColor),
  top: ['Sweater', 'Hoodie', 'Vest', 'Cardigan'], topColor: ['rust', 'sage', 'forest', 'ecru', 'mustard', 'blue', 'berry'], bottom: ['Trousers', 'Wide'], bottomColor: ['charcoal', 'taupe', 'denim', 'olive'], acc: ['Glasses', 'Beanie', 'Headphones', 'Backpack']
};
const two = (a, b) => ({ [a]: b, [a + '_dk']: b + '_dk' }), TONES = ['', '_s', '_b', '_l'];
export const worn = o => (o.acc ?? []).filter(a => !WARD.sets[o.set]?.off.includes(a)); // extras that do not give way to the skin
export function dress(o) {
  const J = WARD.sets[o.set], acc = worn(o), col = o.hairColor ?? 'hair_black';
  const clothes = J ? ['Skin_' + (J.cuts ? J.cuts[o.cut ?? 0][1] : o.set)] : ['Top_' + o.top, 'Bottom_' + o.bottom, 'Shoes'];
  const parts = ['Head', 'Face_' + (o.face ?? 'A'), 'Hair_' + o.hair + (J?.head ?? (acc.includes('Beanie') ? '_Hat' : '')), 'Hands', ...clothes, ...acc.map(a => 'Acc_' + a)].map(p => 'Avatar_' + p);
  const paint = J ? Object.assign({}, ...Object.entries(J.ways[o.way ?? 0][1]).map(([a, b]) => two(a, b))) : { ...two('rust', o.topColor), ...two('charcoal', o.bottomColor), shoe_green: o.shoes ?? 'shoe_green' };
  const swap = { ...paint, hair_black: col, brow: WARD.hairColor[col][2], ...Object.fromEntries(TONES.map(k => ['skin1' + k, `skin${o.skin}${k}`])), ...two('pack', o.packColor ?? 'pack'), ...two('beanie', o.hatColor ?? 'beanie') };
  return { parts, swap: Object.fromEntries(Object.entries(swap).filter(([a, b]) => a !== b)), body: o.body ?? 'Regular', hands: J?.hands ? Object.fromEntries(TONES.map(k => ['skin1' + k, J.hands])) : null, tips: tips(o) };
}
// Dyed tips: how much each colour channel (linear light) is multiplied at the very end of a lock.
export function tips(o) {
  if (!o.tips) return null; const lin = h => [0, 2, 4].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }), a = lin(WARD.hairColor[o.hairColor ?? 'hair_black'][1]), b = lin(WARD.hairColor[o.tips][1]); return b.map((x, i) => x / a[i]);
}
// Files an outfit needs besides avatar.glb.
export const files = o => [o.set && 'skin_' + o.set, WARD.hairNear[o.hair] ? 'hair_' + o.hair : WARD.sets[o.set]?.head === '_Hood' && 'hair_Hood'].filter(Boolean);
// The same person in what every page already has: shown until those files are there.
export const plain = o => ({ ...o, set: undefined, hair: WARD.hairNear[o.hair] ?? o.hair });
// Rest pose in, rest pose out. p: Float32Array in three.js axes (x right, y up, z toward the viewer = Blender -y).
export function shape(p, body, from = 0, to = p.length) {
  const k = SHAPES[body], ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = from; i < to; i += 3) {
    const x = p[i], z = p[i + 1], y = -p[i + 2], sg = Math.sign(x), ax = Math.abs(x), s = (ax - .143) * .5 - (z - .988) * .8660254, arm = ss(.02, .08, s) * ss(.13, .17, ax) * ss(.50, .60, z), leg = 1 - ss(.50, .64, z), f = 1 - ss(1.09, 1.15, z); // f: hats and hoods stay the size of the head
    const dx = f * k.w * Math.min(ax, .15) * (1 - leg) * (1 - ss(.10, .34, s) * arm), dy = f * k.d * Math.min(.12, Math.max(-.12, y - .005)) * (1 - arm) * (1 - leg), cx = .143 + .5 * s, cz = .988 - .8660254 * s;
    p[i] = x + sg * (dx + arm * k.arm * (ax - cx) + leg * k.leg * (ax - .082) * Math.min(1, ax / .05)); p[i + 2] = -(y + dy + arm * k.arm * (y - .010) + leg * k.leg * (y - .008)); p[i + 1] = z + arm * k.arm * (z - cz);
  }
}
// Headphones press a groove into hair that stands taller than the band, so the band and cups lie in the hair.
export function groove(p, from = 0, to = p.length) {
  for (let i = from; i < to; i += 3) { const dx = p[i], dy = p[i + 1] - 1.234, r = Math.hypot(dx / .220, dy / .246), t = Math.min(1, Math.max(0, (Math.abs(p[i + 2] + .018) - .034) / .032)), k = 1 - t * t * (3 - 2 * t); if (k > 0 && r > 1) { const q = 1 + (1 / r - 1) * k; p[i] = dx * q; p[i + 1] = 1.234 + dy * q; } }
}
