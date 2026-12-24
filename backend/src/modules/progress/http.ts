import { Router } from 'express';
import { route } from '../../platform/http.ts';
import type { ProgressService } from './service.ts';
export function createUserRoutes(service: ProgressService) {
  const router = Router();
  router.get(
    '/profile',
    route(async (req, res) => res.json(await service.getUserProfile(req.user.id))),
  );
  router.get(
    '/metrics',
    route(async (req, res) => res.json(await service.getUserMetrics(req.user.id))),
  );
  router.get(
    '/skill-tree',
    route(async (req, res) => res.json(await service.getSkillTree(req.user.id))),
  );
  router.get(
    '/feed',
    route(async (req, res) => res.json(await service.getUserFeed(req.user.id))),
  );
  router.get(
    '/achievements',
    route(async (req, res) => res.json(await service.getUserAchievements(req.user.id))),
  );
  return router;
}
