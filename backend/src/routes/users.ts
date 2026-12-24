import express, { type RequestHandler } from 'express';
import { createUserController } from '../controllers/userController.ts';
import type { Identity } from '../modules/identity/index.ts';
import type { UserRepository } from '../repositories/userRepository.ts';
import { route } from '../platform/http.ts';
export function createUserRoutes(
  identity: Identity,
  repo: UserRepository,
  authenticate: RequestHandler,
  userController: ReturnType<typeof createUserController>,
) {
  const router = express.Router();
  router.use(authenticate);

  router.use(identity.userRoutes);
  router.get(
    '/profile',
    route(async (req, res) => {
      const user = await identity.ownProfile(req.user.id);
      const stats = (await repo.stats(req.user.id)).rows[0];
      const achievements = (await repo.profileAchievements(req.user.id)).rows;
      res.json({
        ok: true,
        user,
        stats: {
          roomsJoined: Number(stats.rooms_joined),
          messagesSent: Number(stats.messages_sent),
          achievementCount: achievements.length,
        },
        achievements,
      });
    }),
  );
  router.get('/metrics', userController.getMetrics);
  router.get('/skill-tree', userController.getSkillTree);
  router.get('/feed', userController.getFeed);
  router.get('/last-session', userController.getLastSession);
  router.get('/achievements', userController.getAchievements);

  return router;
}
