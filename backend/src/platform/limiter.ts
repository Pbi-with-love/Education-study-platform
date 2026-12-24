// shortcut: one server process, move to Redis when a second one runs
export function slidingWindow(max: number, windowMs: number, now = Date.now) {
  const entries = new Map<string, number[]>();
  return (key: string) => {
    const time = now();
    const cutoff = time - windowMs;
    // Keys are ordered by their last accepted event.
    for (const [id, times] of entries) {
      if (times.at(-1)! > cutoff) break;
      entries.delete(id);
    }
    const times = entries.get(key) ?? [];
    while (times.length && times[0] <= cutoff) times.shift();
    if (times.length >= max) return false;
    times.push(time);
    entries.delete(key);
    entries.set(key, times);
    return true;
  };
}
