import { Router } from 'express';
import { createRoomSchema, emptyBodySchema, roomParamsSchema } from '@nexus/contracts';
import { route, validate } from '../../platform/http.ts';
import type { RoomService } from './service.ts';
import type { TopicService } from './topics.ts';
export function createHttp(service: RoomService, topics: TopicService) {
  const roomRoutes = Router(),
    userRoutes = Router(),
    topicRoutes = Router();
  roomRoutes.get(
    '/',
    route(async (req, res) => res.json(await service.getRoomLobby(req.user.id))),
  );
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
  userRoutes.get(
    '/last-session',
    route(async (req, res) => res.json(await service.getLastSession(req.user.id))),
  );
  topicRoutes.get(
    '/trending',
    route(async (_req, res) => res.json(await topics.trending())),
  );
  return { roomRoutes, userRoutes, topicRoutes };
}
