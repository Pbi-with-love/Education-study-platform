import type { EventHandlers } from '../platform/events.ts';

/** A type that both maps handle runs both, `first` first, in the same transaction. */
export function mergeHandlers(first: EventHandlers, second: EventHandlers): EventHandlers {
  const merged: EventHandlers = { ...first };
  for (const [type, next] of Object.entries(second)) {
    const before = merged[type];
    merged[type] = before ? async (event, tx) => { await before(event, tx); await next(event, tx); } : next;
  }
  return merged;
}
