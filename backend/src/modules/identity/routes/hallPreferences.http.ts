import { json, Router, type RequestHandler } from 'express';
import { hallAppearanceUpdateSchema, hallVisibilityUpdateSchema } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route, validate } from '../../../platform/http.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import type { HallPreferencesService } from '../services/hallPreferences.ts';

export function createHallPreferencesRoutes(service: HallPreferencesService, authenticate: RequestHandler) {
  const routes = Router();
  const allow = slidingWindow(60, 10_000);
  const protect: RequestHandler[] = [
    (_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); },
    authenticate,
    (req, _res, next) => next(allow(req.user.id) ? undefined : new AppError('RATE_LIMITED')),
  ];
  routes.get('/hall-preferences', protect,
    route(async (req, res) => res.json(await service.read(req.user.id, data => data))));
  routes.put('/hall-visibility', protect, json(), validate(hallVisibilityUpdateSchema),
    route(async (req, res) => {
      res.json(await service.write(req.user.id, { field: 'visibility', ...req.body }));
    }));
  routes.put('/hall-appearance', protect, json(), route(async (req, res) => {
    const parsed = hallAppearanceUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      const issues = parsed.error.issues;
      if (issues.length === 1 && issues[0].path[0] === 'catalogVersion' && Number.isSafeInteger(req.body?.catalogVersion))
        throw new AppError('INVALID_STATE', 'Unsupported avatar catalog version.', 409);
      throw new AppError('INVALID_INPUT', issues[0].message);
    }
    res.json(await service.write(req.user.id, { field: 'appearance', ...parsed.data }));
  }));
  return routes;
}
