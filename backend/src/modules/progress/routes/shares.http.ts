import { Router, type ErrorRequestHandler } from 'express';
import { createShareSchema } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route, validate } from '../../../platform/http.ts';
import { slidingWindow } from '../../../platform/limiter.ts';
import { notFound, type ShareService } from '../services/shares.ts';

export function createShareRoutes(service: ShareService) {
  const router = Router();
  router.get('/shares', route(async (req, res) => res.json({ ok: true, shares: await service.list(req.user.id) })));
  router.post('/shares', validate(createShareSchema),
    route(async (req, res) => res.status(201).json({ ok: true, link: await service.create(req.user.id, req.body) })));
  router.delete('/shares/:code', route(async (req, res) => {
    await service.remove(req.user.id, req.params.code);
    res.json({ ok: true });
  }));
  return router;
}

// Open to everyone: this router holds one route and no other.
export function createPublicShareRoutes(service: Pick<ShareService, 'open'>) {
  const router = Router();
  // shortcut: set Express "trust proxy" when deployed behind a proxy, as in 015b
  const allow = slidingWindow(60, 60_000);
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    if (!allow(req.ip ?? '')) return next(new AppError('RATE_LIMITED'));
    next();
  });
  router.get('/:code', route(async (req, res) => res.json({ ok: true, share: await service.open(req.params.code) })));
  // A code that cannot be decoded is as unknown as any other.
  router.use(((error, _req, _res, next) => next(error instanceof URIError ? notFound() : error)) as ErrorRequestHandler);
  return router;
}
