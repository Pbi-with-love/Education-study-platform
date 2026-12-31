import { Router } from 'express';
import {
  reportSchema, previewKeySchema, previewQuerySchema, roomsQuerySchema, createRoomSchema, emptyBodySchema, roomParamsSchema,
  inviteParamsSchema, memberParamsSchema, memberCommandSchema, groupParamsSchema,
} from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route, validate } from '../../../platform/http.ts';
import type { RoomService } from '../services/service.ts';
import type { TopicService } from '../services/topics.ts';
import type { createReportService } from '../services/reports.ts';
export function createHttp(service: RoomService, topics: TopicService, reports: ReturnType<typeof createReportService>) {
  const roomRoutes = Router(),
    inviteRoutes = Router(),
    userRoutes = Router(),
    topicRoutes = Router();
  const reportRoutes = Router();
  reportRoutes.post('/', validate(reportSchema), route(async (req, res) => {
    const created = await reports.create(req.user.id, req.body);
    res.status(created ? 201 : 200).json({ ok: true });
  }));
  roomRoutes.get('/:roomId/reports', validate(emptyBodySchema, roomParamsSchema),
    route(async (req, res) => res.json(await reports.list(req.user.id, {roomId:req.params.roomId}))));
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
        .set('Cache-Control', 'private, no-store')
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
  const groupRoutes = Router();
  groupRoutes.get('/:groupId/reports', validate(emptyBodySchema, groupParamsSchema),
    route(async (req,res) => res.json(await reports.list(req.user.id,{groupId:req.params.groupId}))));
  groupRoutes.get('/:groupId/room', validate(emptyBodySchema, groupParamsSchema),
    route(async (req, res) => res.json(await service.showGroupRoom(req.user.id, req.params.groupId))));
  groupRoutes.post('/:groupId/room', validate(emptyBodySchema, groupParamsSchema), route(async (req, res) => {
    const { created, room } = await service.openGroupRoom(req.user.id, req.params.groupId);
    res.status(created ? 201 : 200).json({ ok: true, room });
  }));
  return { reportRoutes, inviteRoutes, roomRoutes, userRoutes, topicRoutes, groupRoutes };
}
