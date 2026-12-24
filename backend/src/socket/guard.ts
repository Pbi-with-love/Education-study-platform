import type { ClientToServerEvents } from '@nexus/contracts';

export function guard<K extends keyof ClientToServerEvents>(
  event: K,
  handle: (data: Parameters<ClientToServerEvents[K]>[0]) => Promise<void>,
) {
  return (data: Parameters<ClientToServerEvents[K]>[0]) => {
    handle(data).catch((error) => console.error(`[socket ${event}]`, error));
  };
}
