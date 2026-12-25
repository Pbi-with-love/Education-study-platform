import { Router } from 'express';
import { groupParamsSchema, groupMessageSchema, groupMessageParamsSchema, emptyBodySchema, messagesQuerySchema, roomParamsSchema } from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import { route, validate } from '../../platform/http.ts';
import type { DiscussionService } from './service.ts';
import type { groupChat } from './groupChat.ts';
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

export function createGroupRoutes(chat: ReturnType<typeof groupChat>) {
  const router = Router();
  const path = '/:groupId/messages';
  router.get(path,validate(emptyBodySchema,groupParamsSchema),route(async (req,res)=>{
    const query = messagesQuerySchema.pick({before:true}).safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT');
    res.json(await chat.history(req.params.groupId,req.user.id,query.data.before));
  }));
  router.post(path,validate(groupMessageSchema,groupParamsSchema),route(async (req,res)=>{
    const {message,isNew} = await chat.send(req.params.groupId,req.user.id,req.body);
    res.status(isNew?201:200).json({ok:true,message});
  }));
  router.delete(path+'/:messageId',validate(emptyBodySchema,groupMessageParamsSchema),route(async (req,res)=>{
    await chat.remove(req.params.groupId,req.user.id,req.params.messageId);
    res.json({ok:true});
  }));
  return router;
}
