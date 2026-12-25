import { Router } from 'express';
import { emptyBodySchema, sharingSchema, socialQuerySchema, userParamsSchema } from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import { route, validate } from '../../platform/http.ts';
import type { Service } from './service.ts';

function before(query: unknown) {
  const result = socialQuerySchema.safeParse(query);
  if (!result.success) throw new AppError('INVALID_INPUT');
  if (!result.data.before) return null;
  const [at,id] = result.data.before.split('_');
  return {at,id};
}

export function createHttp(service: Service) {
  const router = Router();
  const target = validate(emptyBodySchema,userParamsSchema);
  router.get('/sharing',route(async (req,res) => res.json(await service.sharing(req.user.id))));
  router.put('/sharing',validate(sharingSchema),
    route(async (req,res) => res.json(await service.sharing(req.user.id,req.body))));
  router.get('/people/:userId',target,
    route(async (req,res) => res.json(await service.profile(req.user.id,req.params.userId))));
  router.put('/following/:userId',target,
    route(async (req,res) => res.json(await service.change(req.user.id,req.params.userId,'follow'))));
  for (const name of ['following','followers','removed'] as const) {
    router.delete('/'+name+'/:userId',target,
      route(async (req,res) => res.json(await service.change(req.user.id,req.params.userId,name))));
    router.get('/'+name,route(async (req,res) => res.json(await service.list(req.user.id,name,before(req.query)))));
  }
  router.get('/feed',route(async (req,res) => res.json(await service.feed(req.user.id,before(req.query)))));
  return router;
}
