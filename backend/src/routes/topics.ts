import express, { type RequestHandler } from 'express';
import { createTopicController } from '../controllers/topicController.ts';
export function createTopicRoutes(
  authenticate: RequestHandler,
  topicController: ReturnType<typeof createTopicController>,
) {
  const router = express.Router();

  router.use(authenticate);

  router.get('/trending', topicController.trending);
  return router;
}
