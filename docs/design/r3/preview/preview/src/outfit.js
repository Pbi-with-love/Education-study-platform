// Outfit data -> parts, recolours and body shape. Same rules as scripts/nx/cast.py; tests/outfit.test.mjs compares the two.
export const SHAPES = { Slim: { w: -.07, d: -.09, arm: -.09, leg: -.06, tall: .97 }, Regular: { w: 0, d: 0, arm: 0, leg: 0, tall: 1 }, Broad: { w: .10, d: .17, arm: .11, leg: .09, tall: 1.02 } };
export const SHAPED = /Top_|Bottom_|Acc_Backpack/;
export const OPTIONS = {
  skin: [1, 2, 3, 4, 5], face: ['A', 'B', 'C'], body: ['Slim', 'Regular', 'Broad'], hair: ['Tousled', 'Curly', 'Bob', 'Bun', 'Long', 'Crop'], hairColor: ['hair_black', 'hair_brown', 'hair_chest', 'hair_grey'],
  top: ['Sweater', 'Hoodie', 'Vest', 'Cardigan'], topColor: ['rust', 'sage', 'forest', 'ecru', 'mustard', 'blue', 'berry'], bottom: ['Trousers', 'Wide'], bottomColor: ['charcoal', 'taupe', 'denim', 'olive'], acc: ['Glasses', 'Beanie', 'Headphones', 'Backpack']
};
export function dress(o) {
  const acc = o.acc ?? [], two = (a, b) => ({ [a]: b, [a + '_dk']: b + '_dk' });
  const parts = ['Head', 'Face_' + (o.face ?? 'A'), 'Hair_' + o.hair + (acc.includes('Beanie') ? '_Hat' : ''), 'Hands', 'Top_' + o.top, 'Bottom_' + o.bottom, 'Shoes', ...acc.map(a => 'Acc_' + a)].map(p => 'Avatar_' + p);
  const swap = { ...two('rust', o.topColor), ...two('charcoal', o.bottomColor), hair_black: o.hairColor ?? 'hair_black', shoe_green: o.shoes ?? 'shoe_green', ...Object.fromEntries(['', '_s', '_b', '_l'].map(k => ['skin1' + k, `skin${o.skin}${k}`])), ...two('pack', o.packColor ?? 'pack'), ...two('beanie', o.hatColor ?? 'beanie') };
  return { parts, swap: Object.fromEntries(Object.entries(swap).filter(([a, b]) => a !== b)), body: o.body ?? 'Regular' };
}
// Rest pose in, rest pose out. p: Float32Array in three.js axes (x right, y up, z toward the viewer = Blender -y).
export function shape(p, body, from = 0, to = p.length) {
  const k = SHAPES[body], ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = from; i < to; i += 3) {
    const x = p[i], z = p[i + 1], y = -p[i + 2], sg = Math.sign(x), ax = Math.abs(x), s = (ax - .143) * .5 - (z - .988) * .8660254, arm = ss(.02, .08, s) * ss(.13, .17, ax) * ss(.50, .60, z), leg = 1 - ss(.50, .64, z);
    const dx = k.w * Math.min(ax, .15) * (1 - leg) * (1 - ss(.10, .34, s) * arm), dy = k.d * Math.min(.12, Math.max(-.12, y - .005)) * (1 - arm) * (1 - leg), cx = .143 + .5 * s, cz = .988 - .8660254 * s;
    p[i] = x + sg * (dx + arm * k.arm * (ax - cx) + leg * k.leg * (ax - .082)); p[i + 2] = -(y + dy + arm * k.arm * (y - .010) + leg * k.leg * (y - .008)); p[i + 1] = z + arm * k.arm * (z - cz);
  }
}
