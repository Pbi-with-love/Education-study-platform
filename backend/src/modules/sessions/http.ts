import { Router } from 'express';
import { joinRoomSchema, leaveRoomSchema, roomParamsSchema } from '@nexus/contracts';
import { route, validate } from '../../platform/http.ts';
import type { SessionService } from './service.ts';
export function createHttp(service: SessionService) {
  const router = Router();
  router.post(
    '/:roomId/join',
    validate(joinRoomSchema, roomParamsSchema),
    route(async (req, res) => res.json(await service.joinRoomById(req.user.id, req.params.roomId, req.body.inviteCode))),
  );
  router.post(
    '/:roomId/leave',
    validate(leaveRoomSchema, roomParamsSchema),
    route(async (req, res) =>
      res.json(await service.leaveRoomById(req.user.id, req.params.roomId, req.body.sessionId)),
    ),
  );
  return router;
}
