import { Router } from 'express';
import { hallSeatingQuerySchema } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route } from '../../../platform/http.ts';
import type { HallProjection, hallReads } from '../../../platform/hallRead.ts';
import type { HallView } from '../services/hall.ts';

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
