import type { Incoming } from './types.ts';

export function guard<K extends keyof Incoming>(
  event: K,
  handle: (data: Parameters<Incoming[K]>[0]) => Promise<void>,
) {
  return (data: Parameters<Incoming[K]>[0]) => {
    handle(data).catch((error) => console.error(`[socket ${event}]`, error));
  };
}
