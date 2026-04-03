import dotenv from 'dotenv';
import { createClient } from 'redis';

dotenv.config();

const redisUrl = process.env.REDIS_URL;

export const redis = createClient(
  redisUrl
    ? { url: redisUrl }
    : undefined,
);

let connectPromise;

export async function ensureRedis() {
  if (!redis.isOpen) {
    connectPromise ||= redis.connect().catch((error) => {
      connectPromise = undefined;
      throw error;
    });
    await connectPromise;
  }

  return redis;
}
