import express from 'express';
import type { ZodType } from 'zod';
import { adminReportsQuerySchema, adminUsersQuerySchema, adminRoomsQuerySchema, adminActionsQuerySchema,
  adminHandleSchema, adminContentSchema, adminRoleSchema, adminReasonSchema, userParamsSchema,
  reportParamsSchema, roomParamsSchema } from '@nexus/contracts';
import { route, validate } from '../../platform/http.ts';
import { AppError } from '../../platform/appError.ts';
import type { AdminService } from './service.ts';

function query<T>(schema: ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (!result.success) throw new AppError('INVALID_INPUT');
  return result.data;
}

export function createAdminRoutes(service: AdminService) {
  const router = express.Router();
  router.use((req,_res,next) => {
    if (req.user.role !== 'admin') return next(new AppError('NOT_ADMIN'));
    next();
  });
  router.use(express.json());
  router.get('/reports',route(async (req,res) =>
    res.json({ok:true,...await service.reports(req.user.id,query(adminReportsQuerySchema,req.query))})));
  router.get('/users',route(async (req,res) =>
    res.json({ok:true,...await service.users(query(adminUsersQuerySchema,req.query))})));
  router.get('/rooms',route(async (req,res) =>
    res.json({ok:true,...await service.rooms(query(adminRoomsQuerySchema,req.query))})));
  router.get('/actions',route(async (req,res) =>
    res.json({ok:true,...await service.actions(req.user.id,query(adminActionsQuerySchema,req.query).before)})));
  const act = route(async (req,res) => res.json({ok:true,...await service.act(req.user.id,req.params.reportId,req.body)}));
  router.patch('/reports/:reportId',validate(adminHandleSchema,reportParamsSchema),act);
  router.put('/reports/:reportId/content',validate(adminContentSchema,reportParamsSchema),act);
  router.patch('/users/:userId',validate(adminRoleSchema,userParamsSchema),route(async (req,res) =>
    res.json({ok:true,...await service.role(req.user.id,req.params.userId,req.body)})));
  router.post('/rooms/:roomId/close',validate(adminReasonSchema,roomParamsSchema),route(async (req,res) => {
    await service.close(req.user.id,req.params.roomId,req.body.reason);
    res.json({ok:true});
  }));
  return router;
}
