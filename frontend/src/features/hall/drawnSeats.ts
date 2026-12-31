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
