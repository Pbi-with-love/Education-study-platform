import { createClient } from 'redis';
export function createRedis(url?: string) {
  const redis = createClient(url ? { url } : undefined);
  let connectPromise: Promise<unknown> | undefined;
  return async function ensureRedis() {
    if (!redis.isOpen) {
      connectPromise ||= redis.connect().catch((error) => {
        connectPromise = undefined;
        throw error;
      });
      await connectPromise;
    }
    return redis;
  };
}
