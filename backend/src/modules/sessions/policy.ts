type Candidate = { userId: string; role: 'member' | 'moderator'; joinedAt: number };

export function controllerOf(
  hostId: string | null, present: boolean, awayMs: number | null, connected: readonly Candidate[],
) {
  if (present || (awayMs !== null && awayMs < 120_000)) return hostId;
  return connected.toSorted((a, b) =>
    Number(b.role === 'moderator') - Number(a.role === 'moderator')
    || a.joinedAt - b.joinedAt || a.userId.localeCompare(b.userId),
  )[0]?.userId ?? null;
}
