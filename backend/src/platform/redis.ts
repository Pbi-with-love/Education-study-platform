import { createClient } from 'redis';

async function withDeadline(operation: Promise<unknown>) {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    // Under bcrypt load, give queued socket replies a poll phase before declaring an outage.
    timer = setTimeout(() => setImmediate(() => reject(Error('Redis unavailable'))), 1000);
  });
  try {
    await Promise.race([operation, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export function createRedis(url?: string) {
  const redis = createClient({ url, disableOfflineQueue: true });
  redis.on('error', (error) => console.error('Redis connection error', error));

  async function checkConnection() {
    if (!redis.isOpen) await redis.connect();
    if (!redis.isReady) throw Error('Redis unavailable');
    await redis.ping();
  }

  let checking: Promise<void> | undefined;
  return async function ensureRedis() {
    // Keep a timed-out probe until it settles. Later calls fail fast instead of
    // queuing more pings or waiting a second time during the same login.
    checking ??= withDeadline(checkConnection().finally(() => { checking = undefined; }));
    await checking;
    return redis;
  };
}
