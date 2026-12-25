import { Router } from 'express';
import type { createSummaryService } from '../services/summary.ts';
import { emptyBodySchema, groupParamsSchema, sessionParamsSchema, joinRoomSchema, leaveRoomSchema, roomParamsSchema } from '@nexus/contracts';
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
    route(async (req, res) => res.json(await service.joinRoomById(req.user.id, req.params.roomId, req.body.inviteCode, req.body.silent))),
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
