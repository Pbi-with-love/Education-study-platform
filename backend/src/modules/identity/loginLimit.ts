import { AppError } from '../../platform/appError.ts';
import { withDeadline, type createRedis } from '../../platform/redis.ts';

export function createLoginLimit(ensureRedis: ReturnType<typeof createRedis>) {
  return async function limitLogin<T>(ip: string, login: () => Promise<T>) {
    const key = 'login:' + ip;
    let redis, count;
    try {
      redis = await ensureRedis();
      [count] = await withDeadline(redis, redis.multi().incr(key).expire(key, 900, 'NX').exec());
    } catch (error) {
      console.error('Login limit unavailable', error);
      return login();
    }
    let failed = false;
    try {
      if (Number(count) > 10)
        throw new AppError('RATE_LIMITED', 'Too many failed logins. Try again later.');
      return await login();
    } catch (error) {
      failed = error instanceof AppError && error.code === 'INVALID_CREDENTIALS';
      throw error;
    } finally {
      if (!failed) {
        // Remove an empty window atomically so a success cannot start the next window.
        await withDeadline(redis, redis.eval(
          "if redis.call('DECR', KEYS[1]) <= 0 then redis.call('DEL', KEYS[1]) end",
          { keys: [key] },
        )).catch((error) => console.error('Login counter release failed', error));
      }
    }
  };
}
