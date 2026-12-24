import { Router } from 'express';
import { route } from '../../platform/http.ts';
import type { DiscussionService } from './service.ts';
export function createRoomRoutes(service: DiscussionService) {
  const router = Router();
  router.get(
    '/knowledge-feed',
    route(async (_req, res) => res.json(await service.getKnowledgeFeed())),
  );
  return router;
}
