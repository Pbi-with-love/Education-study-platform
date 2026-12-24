import { describeError, type Logger } from './logger.ts';
import { createClient } from 'redis';

// Gives up after 10 turns of a 100 ms interval, not after 1 s of wall time: a blocked event loop
// spends one turn however long the block. Returns the cancel function.
function afterDeadline(expire: () => void) {
  let turns = 10;
  let last: NodeJS.Immediate | undefined;
  const timer = setInterval(() => {
    if (--turns) return;
    clearInterval(timer);
    // A reply that is already waiting is read first.
    last = setImmediate(expire);
  }, 100);
  return () => {
    clearInterval(timer);
    clearImmediate(last);
  };
}

// A connection that misses the deadline is dropped: it can stay open and silent for minutes.
// Dropping rejects its other pending commands, and the next ensureRedis() opens a new one.
export async function withDeadline<T>(
  redis: { isReady: boolean; disconnect(): Promise<void> },
  operation: Promise<T>,
) {
  const expired = Error('Redis unavailable');
  let cancel: (() => void) | undefined;
  const deadline = new Promise<never>((_, reject) => {
    cancel = afterDeadline(() => reject(expired));
  });
  try {
    return await Promise.race([operation, deadline]);
  } catch (error) {
    if (error === expired && redis.isReady) await redis.disconnect();
    throw error;
  } finally {
    cancel?.();
  }
}

export function createRedis(url?: string, logger?: Logger): (() => Promise<ReturnType<typeof createClient>>) & {
  close?: () => Promise<void>;
} {
  // ensureRedis reconnects on demand; a second, library-owned loop races it and orphans sockets.
  const redis = createClient({ url, disableOfflineQueue: true, socket: { reconnectStrategy: false } });
  redis.on('error', (error) => logger?.error({ err: describeError(error) }, 'Redis connection error'));

  // connectTimeout covers only TCP, so an accepted but silent handshake needs its own limit.
  let cancelHandshake: (() => void) | undefined;
  const handshakeOver = () => cancelHandshake?.();
  redis.on('connect', () => {
    handshakeOver();
    cancelHandshake = afterDeadline(() => {
      redis.disconnect().catch((error) => logger?.error({ err: describeError(error) }, 'Redis disconnect failed'));
    });
  });
  redis.on('ready', handshakeOver);
  redis.on('error', handshakeOver);
  redis.on('end', handshakeOver);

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
