import { Router } from 'express';
import { route, validate } from '../../../platform/http.ts';
import { AppError } from '../../../platform/appError.ts';
import { emptyBodySchema, groupParamsSchema, metricsQuerySchema, studyPlanSchema } from '@nexus/contracts';
import type { ProgressService } from '../services/service.ts';
export function createUserRoutes(service: ProgressService) {
  const router = Router();
  router.get(
    '/profile',
    route(async (req, res) => res.json(await service.getUserProfile(req.user.id))),
  );
  router.get(
    '/metrics',
    route(async (req, res) => {
      const query = metricsQuerySchema.safeParse(req.query);
      if (!query.success) throw new AppError('INVALID_INPUT', query.error.issues[0].message);
      res.json(await service.getUserMetrics(req.user.id, query.data.days));
    }),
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
  router.get('/desk', route(async (req, res) => res.json(await service.getDesk(req.user.id))));
  router.put('/desk', route(async (req, res) => res.json(await service.putDesk(req.user.id, req.body))));
  router.get('/study-plan', route(async (req, res) =>
    res.set('Cache-Control', 'no-store').json(await service.getStudyPlan(req.user.id))));
  router.put('/study-plan', validate(studyPlanSchema), route(async (req, res) =>
    res.json(await service.putStudyPlan(req.user.id, req.body))));
  return router;
}
export function createGroupRoutes(service: ProgressService) {
  const router = Router();
  router.get('/:groupId/streak', validate(emptyBodySchema, groupParamsSchema),
    route(async (req, res) => res.json(await service.getGroupStreak(req.params.groupId, req.user.id))));
  return router;
}
