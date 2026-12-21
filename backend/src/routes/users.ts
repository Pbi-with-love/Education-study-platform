import express, { type RequestHandler } from 'express';
import { createUserController } from '../controllers/userController.ts';
export function createUserRoutes(
  authenticate: RequestHandler,
  userController: ReturnType<typeof createUserController>,
) {
  const router = express.Router();
  router.use(authenticate);

  router.get('/profile', userController.getProfile);
  router.put('/profile', userController.updateProfile);
  router.get('/metrics', userController.getMetrics);
  router.get('/skill-tree', userController.getSkillTree);
  router.get('/feed', userController.getFeed);
  router.get('/last-session', userController.getLastSession);
  router.get('/achievements', userController.getAchievements);

  return router;
}
