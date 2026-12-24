import { Router } from 'express';
import { emptyBodySchema, messagesQuerySchema, roomParamsSchema } from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import { route, validate } from '../../platform/http.ts';
import type { DiscussionService } from './service.ts';
export function createRoomRoutes(service: DiscussionService) {
  const router = Router();
  router.get(
    '/knowledge-feed',
    route(async (_req, res) => res.json(await service.getKnowledgeFeed())),
  );
  router.get(
    '/:roomId/messages',
    validate(emptyBodySchema, roomParamsSchema),
    route(async (req, res) => {
      const query = messagesQuerySchema.safeParse(req.query);
      if (!query.success) throw new AppError('INVALID_INPUT', query.error.issues[0].message);
      res.json(await service.history(String(req.params.roomId), req.user.id, query.data.before, query.data.inviteCode));
    }),
  );
  return router;
}
