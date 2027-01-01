export function seatedDrawLimits(width: number, mode: 'hall' | 'seated', withCrowd: boolean) {
  const phone = width < 600;
  const detail = withCrowd
    ? (mode === 'hall' ? (phone ? 5 : 9) : (phone ? 6 : 10))
    : (mode === 'hall' ? (phone ? 3 : 5) : (phone ? 8 : 10));
  const simple = withCrowd ? (phone ? 4 : 12) : (phone ? 2 : 8);
  return { detail, simple };
}

export function rankSeatedDraws(
  people: readonly { key: string; distance: number; visible: boolean }[],
  width: number,
  mode: 'hall' | 'seated',
  withCrowd = false,
): { detailed: string[]; simple: string[]; crowd: string[] } {
  const phone = width < 600;
  const { detail: detailLimit, simple: simpleLimit } = seatedDrawLimits(width, mode, withCrowd);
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
