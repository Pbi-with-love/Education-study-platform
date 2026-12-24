import { createClient } from 'redis';

export function createRedis(url?: string) {
  const redis = createClient({ url, disableOfflineQueue: true });
  redis.on('error', (error) => console.error('Redis connection error', error));

  let connecting: Promise<unknown> | undefined;
  return async function ensureRedis() {
    if (!redis.isOpen) {
      // Share the initial wait. After the deadline, fail fast while Redis reconnects.
      let timer: NodeJS.Timeout;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Redis unavailable')), 1000);
      });
      connecting = Promise.race([redis.connect(), deadline]).finally(() => {
        clearTimeout(timer);
        connecting = undefined;
      });
    }
    if (connecting) await connecting;
    if (!redis.isReady) throw Error('Redis unavailable');
    return redis;
  };
}
