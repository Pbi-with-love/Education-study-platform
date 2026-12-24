import { Router } from 'express';
import { route } from '../../platform/http.ts';
import type { SessionService } from './service.ts';
export function createHttp(service: SessionService) {
  const router = Router();
  router.post(
    '/:roomId/join',
    route(async (req, res) => res.json(await service.joinRoomById(req.user.id, req.params.roomId))),
  );
  router.post(
    '/:roomId/leave',
    route(async (req, res) =>
      res.json(await service.leaveRoomById(req.user.id, req.params.roomId, req.body?.sessionId)),
    ),
  );
  return router;
}
