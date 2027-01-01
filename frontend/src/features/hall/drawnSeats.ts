/** How much nearer someone must be before they replace a person already drawn (metres). */
const KEEP_M = 1;

/** Which seated people to draw: the nearest, without swapping two who are about as far. */
export function pickDrawnSeats(
  seats: readonly { key: string; x: number; y: number }[],
  from: readonly [number, number],
  max: number,
  drawn: ReadonlySet<string>,
): Set<string> {
  const ranked = seats
    .map((seat) => ({
      key: seat.key,
      distance: Math.hypot(seat.x - from[0], seat.y - from[1]) - (drawn.has(seat.key) ? KEEP_M : 0),
    }))
    .sort((a, b) => a.distance - b.distance);
  return new Set(ranked.slice(0, max).map((seat) => seat.key));
}

/** The nearest table within reach that has a room. `withRoom` null: not told yet, so any table. */
export function nearestTableAnchor(
  tables: Readonly<Record<string, readonly [number, number]>>,
  pos: readonly [number, number],
  withRoom: ReadonlySet<string> | null,
  radius: number,
): string | null {
  let best: string | null = null;
  let bestSq = radius * radius;
  for (const [anchorId, [x, y]] of Object.entries(tables)) {
    if (withRoom && !withRoom.has(anchorId)) continue;
    const sq = (pos[0] - x) ** 2 + (pos[1] - y) ** 2;
    if (sq <= bestSq) {
      bestSq = sq;
      best = anchorId;
    }
  }
  return best;
}

export function rankSeatedDraws(
  people: readonly { key: string; distance: number; visible: boolean }[],
  width: number,
  mode: 'hall' | 'seated',
  withCrowd = false,
): { detailed: string[]; simple: string[]; crowd: string[] } {
  const phone = width < 600;
  const detailLimit = withCrowd
    ? (mode === 'hall' ? (phone ? 5 : 9) : (phone ? 6 : 10))
    : (mode === 'hall' ? (phone ? 3 : 5) : (phone ? 8 : 10));
  const simpleLimit = withCrowd ? (phone ? 4 : 12) : (phone ? 2 : 8);
  const simpleDistance = phone ? 12 : 16;
  const detailed: string[] = [];
  const simple: string[] = [];
  const crowd: string[] = [];
  const visible = people.filter((person) => person.visible).sort((a, b) => a.distance - b.distance);
  for (const { key, distance } of visible) {
    if (detailed.length < detailLimit && (distance <= 9 || (!withCrowd && mode === 'seated'))) detailed.push(key);
    else if (simple.length < simpleLimit && distance <= simpleDistance) simple.push(key);
    else crowd.push(key);
  }
  return { detailed, simple, crowd };
}

/** Renderer detail and device budgets use the shorter viewport side. */
export function isHallPhone(width: number, height: number): boolean {
  return Math.min(width, height) < 600;
}
