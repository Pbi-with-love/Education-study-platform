import { Router, type RequestHandler } from 'express';
import { hallSeatingQuerySchema, type HallStamp } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route } from '../../../platform/http.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import { describeError, type Logger } from '../../../platform/logger.ts';
import type { HallView } from '../services/hall.ts';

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

export function createHallRoutes(view: HallView, hall: HallProjection, reads: ReturnType<typeof hallReads>) {
  const router = Router();
  router.get('/hall-rooms', reads.protect('tables'), route(async (req, res) => {
    res.json({ ok: true, rooms: await reads.verified('tables', req.user.id, () => view.placed(req.user.id)) });
  }));
  router.get('/hall-seating', reads.protect('tables'), route(async (req, res) => {
    // Express 4 turns more than 20 repeated keys into an object, so read the query itself.
    const query = new URLSearchParams(req.originalUrl.split('?')[1]);
    const parsed = hallSeatingQuerySchema.safeParse({ roomId: query.getAll('roomId') });
    if (!parsed.success || [...query.keys()].some(key => key !== 'roomId')) throw new AppError('INVALID_INPUT');
    // Stamp first: a change while reading leaves the answer at the old revision.
    const stamp = hall.projectionStamp('tables', req.user.id);
    const result = await reads.verified('tables', req.user.id, () => view.seating(req.user.id, parsed.data.roomId));
    res.json({ ok: true, stamp, ...result });
  }));
  return router;
}
