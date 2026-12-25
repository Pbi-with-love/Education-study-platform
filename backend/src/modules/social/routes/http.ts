import { Router } from 'express';
import type { createRanking } from '../services/ranking.ts';
import type { createBuddies } from '../services/buddies.ts';
import { buddySwitchSchema, rankingSwitchSchema, emptyBodySchema, sharingSchema, socialQuerySchema, userParamsSchema } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route, validate } from '../../../platform/http.ts';
import type { Service } from '../services/service.ts';

function before(query: unknown) {
  const result = socialQuerySchema.safeParse(query);
  if (!result.success) throw new AppError('INVALID_INPUT');
  if (!result.data.before) return null;
  const [at,id] = result.data.before.split('_');
  return {at,id};
}

export function createHttp(service: Service, buddies: ReturnType<typeof createBuddies>, ranking: ReturnType<typeof createRanking>) {
  const router = Router();
  const target = validate(emptyBodySchema,userParamsSchema);
  router.get('/ranking',route(async (req,res) => res.json({ok:true,ranking:await ranking.get(req.user.id,new Date())})));
  router.put('/ranking',validate(rankingSwitchSchema),route(async (req,res) => {
    await ranking.set(req.user.id,req.body.on);
    res.json({ok:true,on:req.body.on});
  }));
  router.get('/buddies',route(async (req,res) => res.json({ok:true,buddies:await buddies.list(req.user.id)})));
  router.put('/buddies',validate(buddySwitchSchema),route(async (req,res) => {
    await buddies.setSuggested(req.user.id,req.body.on);
    res.json({ok:true,on:req.body.on});
  }));
  router.delete('/buddies/:userId',target,route(async (req,res) => {
    await buddies.dismiss(req.user.id,req.params.userId);
    res.json({ok:true});
  }));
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
