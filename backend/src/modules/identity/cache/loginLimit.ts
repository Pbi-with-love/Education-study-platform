import { describeError, type Logger } from '../../../platform/logger.ts';
import { AppError } from '../../../platform/appError.ts';
import { withDeadline, type createRedis } from '../../../platform/redis.ts';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_IPS = 10_000;

export function createLoginLimit(ensureRedis: ReturnType<typeof createRedis>, now = Date.now, logger?: Logger) {
  // The same count as in Redis, so an outage cannot open a second set of guesses.
  // shortcut: one server process, needs a shared store when a second one runs
  const attempts = new Map<string, { count: number; until: number }>();

  function take(ip: string) {
    const time = now();
    let entry = attempts.get(ip);
    if (!entry || entry.until <= time) {
      attempts.delete(ip);
      // All windows are equally long, so the map's order is the order in which they end.
      for (const [oldest, { until }] of attempts) {
        if (until > time && attempts.size < MAX_IPS) break;
        attempts.delete(oldest);
      }
      entry = { count: 0, until: time + WINDOW_MS };
      attempts.set(ip, entry);
    }
    entry.count++;
    return entry;
  }

  return async function limitLogin<T>(ip: string, login: () => Promise<T>) {
    const key = 'login:' + ip;
    const blocked = () => new AppError('RATE_LIMITED', 'Too many failed logins. Try again later.');
    // Taken before the first await, so parallel attempts cannot all pass.
    const entry = take(ip);
    let counted: Awaited<ReturnType<typeof ensureRedis>> | undefined;
    let failed = false;
    try {
      if (entry.count > 10) throw blocked();
      try {
        const redis = await ensureRedis();
        const [count] = await withDeadline(redis, redis.multi().incr(key).expire(key, 900, 'NX').exec());
        counted = redis;
        if (Number(count) > 10) throw blocked();
      } catch (error) {
        if (error instanceof AppError) throw error;
        logger?.error({ err: describeError(error) }, 'Login limit unavailable');
      }
      return await login();
    } catch (error) {
      failed = error instanceof AppError && (error.code === 'INVALID_CREDENTIALS' || error.code === 'WRONG_PASSWORD');
      throw error;
    } finally {
      if (!failed) {
        if (--entry.count <= 0 && attempts.get(ip) === entry) attempts.delete(ip);
        // Remove an empty window atomically so a success cannot start the next window.
        if (counted) {
          await withDeadline(counted, counted.eval(
            "if redis.call('DECR', KEYS[1]) <= 0 then redis.call('DEL', KEYS[1]) end",
            { keys: [key] },
          )).catch((error) => logger?.error({ err: describeError(error) }, 'Login counter release failed'));
        }
      }
    }
  };
}
