import { Router, type Request } from 'express';
import {
  challengeCodeSchema, createGroupSchema, emptyBodySchema, weeklyGoalSchema, groupInviteSchema, groupMemberParamsSchema, groupOwnerSchema, groupParamsSchema,
  groupRoleSchema, previewQuerySchema, updateGroupSchema,
} from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import { route, validate } from '../../../platform/http.ts';
import type { ChallengeService } from '../services/challenges.ts';
import type { GroupService } from '../services/service.ts';

export function createHttp(service: GroupService, challenges: ChallengeService) {
  const router = Router();
  const inGroup = (schema: typeof emptyBodySchema | Parameters<typeof validate>[0] = emptyBodySchema) =>
    validate(schema, groupParamsSchema);
  const onMember = (schema: Parameters<typeof validate>[0] = emptyBodySchema) => validate(schema, groupMemberParamsSchema);
  const ids = (req: Request) => [req.user.id, req.params.groupId] as const;

  router.get('/', route(async (req, res) => res.json(await service.list(req.user.id))));
  router.post('/', validate(createGroupSchema),
    route(async (req, res) => res.status(201).json(await service.create(req.user.id, req.body))));
  router.get('/:groupId', inGroup(), route(async (req, res) => res.json(await service.read(...ids(req)))));
  router.patch('/:groupId', inGroup(updateGroupSchema),
    route(async (req, res) => res.json(await service.edit(...ids(req), req.body))));
  router.get('/:groupId/preview', inGroup(), route(async (req, res) => {
    const query = previewQuerySchema.safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT', query.error.issues[0].message);
    res.json(await service.preview(...ids(req), query.data.inviteCode));
  }));
  router.post('/:groupId/join', inGroup(previewQuerySchema),
    route(async (req, res) => res.json(await service.join(...ids(req), req.body.inviteCode))));
  router.post('/:groupId/leave', inGroup(), route(async (req, res) => res.json(await service.leave(...ids(req)))));
  router.put('/:groupId/owner', inGroup(groupOwnerSchema),
    route(async (req, res) => res.json(await service.handOver(...ids(req), req.body.userId))));
  router.delete('/:groupId/members/:userId', onMember(),
    route(async (req, res) => res.json(await service.remove(...ids(req), req.params.userId))));
  router.patch('/:groupId/members/:userId', onMember(groupRoleSchema),
    route(async (req, res) => res.json(await service.setRole(...ids(req), req.params.userId, req.body.role))));
  router.post('/:groupId/invite-link', inGroup(),
    route(async (req, res) => res.status(201).json(await service.makeLink(...ids(req)))));
  router.delete('/:groupId/invite-link', inGroup(),
    route(async (req, res) => res.json(await service.withdrawLink(...ids(req)))));
  router.post('/:groupId/invitations', inGroup(groupInviteSchema), route(async (req, res) => {
    const created = await service.invite(...ids(req), req.body.username);
    res.status(created ? 201 : 200).json({ ok: true });
  }));
  router.delete('/:groupId/invitations/:userId', onMember(),
    route(async (req, res) => res.json(await service.endInvitation(...ids(req), req.params.userId))));
  router.get('/:groupId/week', inGroup(),
    route(async (req, res) => res.json(await challenges.readWeek(...ids(req)))));
  router.put('/:groupId/weekly-goal', inGroup(weeklyGoalSchema),
    route(async (req, res) => res.json(await challenges.setGoal(...ids(req), req.body.minutes))));
  router.get('/:groupId/challenge', inGroup(),
    route(async (req, res) => res.json(await challenges.read(...ids(req)))));
  router.post('/:groupId/challenge/link', inGroup(),
    route(async (req, res) => res.status(201).json(await challenges.makeLink(...ids(req)))));
  router.delete('/:groupId/challenge/link', inGroup(),
    route(async (req, res) => res.json(await challenges.withdrawLink(...ids(req)))));
  router.get('/:groupId/challenge/preview', inGroup(), route(async (req, res) => {
    const query = challengeCodeSchema.safeParse(req.query);
    if (!query.success) throw new AppError('INVALID_INPUT', query.error.issues[0].message);
    res.json(await challenges.preview(...ids(req), query.data.code));
  }));
  router.post('/:groupId/challenge/accept', inGroup(challengeCodeSchema),
    route(async (req, res) => res.status(201).json(await challenges.accept(...ids(req), req.body.code))));
  router.post('/:groupId/challenge/stop', inGroup(),
    route(async (req, res) => res.json(await challenges.stop(...ids(req)))));
  return router;
}
