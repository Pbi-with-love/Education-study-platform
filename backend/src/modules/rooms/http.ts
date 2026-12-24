import { Router } from 'express';
import {
  previewKeySchema, previewQuerySchema, roomsQuerySchema, createRoomSchema, emptyBodySchema, roomParamsSchema,
  inviteParamsSchema, memberParamsSchema, memberCommandSchema,
} from '@nexus/contracts';
import { AppError } from '../../platform/appError.ts';
import { route, validate } from '../../platform/http.ts';
import type { RoomService } from './service.ts';
import type { TopicService } from './topics.ts';
export function createHttp(service: RoomService, topics: TopicService) {
  const roomRoutes = Router(),
    inviteRoutes = Router(),
    userRoutes = Router(),
    topicRoutes = Router();
  roomRoutes.get(
    '/',
    route(async (req, res) => {
      const query = roomsQuerySchema.safeParse(req.query);
      if (!query.success) throw new AppError('INVALID_INPUT', query.error.issues[0].message);
      res.json(await service.getRoomLobby(req.user.id, query.data));
    }),
  );
  roomRoutes.get('/:slugOrId/preview', route(async (req, res) => {
    if (!previewKeySchema.safeParse(req.params.slugOrId).success) throw new AppError('ROOM_NOT_FOUND');
    const query = previewQuerySchema.safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT', query.error.issues[0].message);
    res.json(await service.preview(req.user.id, String(req.params.slugOrId), query.data.inviteCode));
  }));
  roomRoutes.post(
    '/',
    validate(createRoomSchema),
    route(async (req, res) =>
      res
        .status(201)
        .json(
          await service.createRoom(req.user.id, {
            ...req.body,
            userDisplayName: req.user.display_name,
            userUsername: req.user.username,
          }),
        ),
    ),
  );
  roomRoutes.post(
    '/:roomId/close',
    validate(emptyBodySchema, roomParamsSchema),
    route(async (req, res) => res.json(await service.closeRoom(req.user.id, req.params.roomId))),
  );
  roomRoutes.post(
    '/:roomId/invites',
    validate(emptyBodySchema, roomParamsSchema),
    route(async (req, res) => res.status(201).json(await service.createInvite(req.user.id, req.params.roomId))),
  );
  inviteRoutes.delete(
    '/:inviteId',
    validate(emptyBodySchema, inviteParamsSchema),
    route(async (req, res) => res.json(await service.revokeInvite(req.user.id, req.params.inviteId))),
  );
  roomRoutes.get(
    '/:roomId/access',
    validate(emptyBodySchema, roomParamsSchema),
    route(async (req, res) => res.json(await service.getAccess(req.user.id, req.params.roomId))),
  );
  roomRoutes.patch(
    '/:roomId/members/:userId',
    validate(memberCommandSchema, memberParamsSchema),
    route(async (req, res) => res.json(
      await service.changeMember(req.user.id, req.params.roomId, req.params.userId, req.body),
    )),
  );
  userRoutes.get(
    '/last-session',
    route(async (req, res) => res.json(await service.getLastSession(req.user.id))),
  );
  topicRoutes.get('/', route(async (_req, res) => res.json(await topics.list())));
  topicRoutes.get(
    '/trending',
    route(async (_req, res) => res.json(await topics.trending())),
  );
  return { inviteRoutes, roomRoutes, userRoutes, topicRoutes };
}
