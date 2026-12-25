import { Router } from 'express';
import {
  emptyBodySchema, notificationSettingsSchema, notificationsQuerySchema, readNotificationsSchema,
} from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route, validate } from '../../../platform/http.ts';
import type { NotificationService } from '../services/service.ts';

export function createHttp(service: NotificationService) {
  const router = Router();
  router.get('/', route(async (req, res) => {
    const query = notificationsQuerySchema.safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT', query.error.issues[0].message);
    res.json(await service.list(req.user.id, query.data.before));
  }));
  router.post('/read', validate(readNotificationsSchema),
    route(async (req, res) => res.json(await service.read(req.user.id, req.body.ids ?? null))));
  router.get('/settings', validate(emptyBodySchema),
    route(async (req, res) => res.json(await service.settings(req.user.id))));
  router.put('/settings', validate(notificationSettingsSchema),
    route(async (req, res) => res.json(await service.saveSettings(req.user.id, req.body))));
  return router;
}
