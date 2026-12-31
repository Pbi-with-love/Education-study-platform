export type Box = { left: number; top: number; right: number; bottom: number };

const GAP = 8;

const overlaps = (a: Box, b: Box) =>
  a.left < b.right + GAP && a.right > b.left - GAP && a.top < b.bottom + GAP && a.bottom > b.top - GAP;

/**
 * A spot for a label of `w` × `h` inside `free` that touches nothing in `avoid` or `heads`.
 * With `aboveOnly` it must also sit above its table's heads. Null: no such spot.
 */
export function placeTag(input: {
  anchor: { x: number; y: number };
  w: number;
  h: number;
  free: Box;
  avoid: readonly Box[];
  heads?: Box;
  aboveOnly: boolean;
}): Box | null {
  const { anchor, w, h, free, heads, aboveOnly } = input;
  if (w > free.right - free.left || h > free.bottom - free.top) return null;
  const avoid = heads ? [heads, ...input.avoid] : input.avoid;
  const fit = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
  const preferred = (heads ? Math.min(anchor.y, heads.top - GAP) : anchor.y) - h;
  const tops = [preferred, ...avoid.map((a) => a.top - GAP - h)];
  const lefts = [anchor.x - w / 2, ...avoid.flatMap((a) => [a.left - GAP - w, a.right + GAP])];
  for (const t of tops) {
    const top = fit(t, free.top, free.bottom - h);
    if (aboveOnly && heads && top + h > heads.top - GAP) continue;
    for (const l of lefts) {
      const left = fit(l, free.left, free.right - w);
      const box = { left, top, right: left + w, bottom: top + h };
      if (!avoid.some((a) => overlaps(box, a))) return box;
    }
  }
  return null;
}
