import { Router } from 'express';
import type { createSummaryService } from '../services/summary.ts';
import { emptyBodySchema, groupParamsSchema, sessionParamsSchema, joinRoomSchema, leaveRoomSchema, roomParamsSchema, entryParamsSchema } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import { route, validate } from '../../../platform/http.ts';
import type { SessionService } from '../services/service.ts';
export function createSessionRoutes(service: ReturnType<typeof createSummaryService>) {
  const router = Router();
  router.get('/:sessionId/summary', validate(emptyBodySchema, sessionParamsSchema), route(async (req, res) =>
    res.json({ ok: true, summary: await service.getSummary(req.params.sessionId, req.user.id) })));
  return router;
}

export function createHttp(service: SessionService) {
  const router = Router();
  router.post(
    '/:roomId/join',
    validate(joinRoomSchema, roomParamsSchema),
    route(async (req, res) => {
      const roomId = String(req.params.roomId);
      res.set('Cache-Control', 'private, no-store');
      res.json(await service.joinRoomById(req.user.id, roomId, req.body.inviteCode, req.body.silent, req.body.requestId));
    }),
  );
  router.post(
    '/:roomId/leave',
    validate(leaveRoomSchema, roomParamsSchema),
    route(async (req, res) => res.json(await service.leaveRoomById(req.user.id, req.params.roomId))),
  );
  return router;
}
export function createGroupRoutes(service: ReturnType<typeof createSummaryService>) {
  const router = Router();
  router.get('/:groupId/last-session', validate(emptyBodySchema, groupParamsSchema),
    route(async (req, res) => res.json(await service.getGroupLastSession(req.params.groupId, req.user.id))));
  return router;
}


export function createEntryRoutes(service: SessionService) {
  const router = Router();
  const allowWrite = slidingWindow(20, 10_000);
  router.get('/:requestId', validate(emptyBodySchema, entryParamsSchema), route(async (req, res) =>
    res.json(await service.ownedEntry(req.user.id, req.params.requestId, false))));
  router.delete('/:requestId', validate(emptyBodySchema, entryParamsSchema), route(async (req, res) => {
    if (!allowWrite(req.user.id)) throw new AppError('RATE_LIMITED');
    res.json(await service.ownedEntry(req.user.id, req.params.requestId, true));
  }));
  return router;
}
