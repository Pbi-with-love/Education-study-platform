import { createClient } from 'redis';

// A connection that misses the deadline is dropped: it can stay open and silent for minutes.
// Dropping rejects its other pending commands, and the next ensureRedis() opens a new one.
export async function withDeadline<T>(
  redis: { isReady: boolean; disconnect(): Promise<void> },
  operation: Promise<T>,
) {
  const expired = Error('Redis unavailable');
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    // Under bcrypt load, give queued socket replies a poll phase before declaring an outage.
    timer = setTimeout(() => setImmediate(() => reject(expired)), 1000);
  });
  try {
    return await Promise.race([operation, deadline]);
  } catch (error) {
    if (error === expired && redis.isReady) await redis.disconnect();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function createRedis(url?: string): (() => Promise<ReturnType<typeof createClient>>) & {
  close?: () => Promise<void>;
} {
  // ensureRedis reconnects on demand; a second, library-owned loop races it and orphans sockets.
  const redis = createClient({ url, disableOfflineQueue: true, socket: { reconnectStrategy: false } });
  redis.on('error', (error) => console.error('Redis connection error', error));

  // connectTimeout covers only TCP, so an accepted but silent handshake needs its own limit.
  let handshake: NodeJS.Timeout | undefined;
  redis.on('connect', () => {
    clearTimeout(handshake);
    handshake = setTimeout(() => {
      redis.disconnect().catch((error) => console.error('Redis disconnect failed', error));
    }, 1000);
  });
  redis.on('ready', () => clearTimeout(handshake));
  redis.on('error', () => clearTimeout(handshake));
  redis.on('end', () => clearTimeout(handshake));

  async function checkConnection() {
    if (!redis.isOpen) await redis.connect();
    await redis.ping();
  }

  let checking: Promise<void> | undefined;
  async function ensureRedis() {
    // Callers share one probe, so a silent connection is dropped once. While still
    // connecting, a timed-out probe stays until it settles and later calls fail fast.
    checking ??= withDeadline(redis, checkConnection().finally(() => { checking = undefined; }));
    await checking;
    return redis;
  }
  return Object.assign(ensureRedis, {
    async close() {
      if (redis.isOpen) await redis.disconnect();
    },
  });
}
