import express, { type RequestHandler } from 'express';
import { createAuthController } from '../controllers/authController.ts';
export function createAuthRoutes(
  authenticate: RequestHandler,
  authController: ReturnType<typeof createAuthController>,
) {
  const router = express.Router();

  router.post('/register', authController.register);
  router.post('/login', authController.login);
  router.post('/refresh', authController.refresh);
  router.get('/me', authenticate, authController.me);
  router.post('/logout', authController.logout);

  return router;
}
