import type { HallStamp } from '@nexus/contracts';
import type { RequestHandler } from 'express';
import { AppError } from './appError.ts';
import { slidingWindow } from './limiter.ts';
import { describeError, type Logger } from './logger.ts';

type Scope = 'tables' | 'friends';
export type HallProjection = {
  projectionStamp: (scope: Scope, userId: string) => HallStamp;
  invalidate: (scope: Scope, userIds: string[]) => void;
};
export type HallAuthenticate = (unavailable: (userId: string) => void) => RequestHandler;

/** What every hall read goes through: never cached, and no half answer when the state cannot be read. */
export function hallReads(hall: HallProjection, authenticate: HallAuthenticate, logger: Logger) {
  const allow = slidingWindow(60, 10_000);
  return {
    protect(scope: Scope): RequestHandler[] {
      return [
        (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); },
        authenticate(userId => hall.invalidate(scope, [userId])),
        (req, _res, next) => next(allow(req.user.id) ? undefined : new AppError('RATE_LIMITED')),
      ];
    },
    async verified<T>(scope: Scope, userId: string, work: () => Promise<T>) {
      try {
        return await work();
      } catch (error) {
        if (error instanceof AppError) throw error;
        logger.error({ err: describeError(error) }, '[hall read]');
        hall.invalidate(scope, [userId]);
        throw new AppError('HALL_UNAVAILABLE', 'The hall could not be verified.', 503);
      }
    },
  };
}
