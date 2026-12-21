import express, { type RequestHandler } from 'express';
import { createRoomController } from '../controllers/roomController.ts';
export function createRoomRoutes(
  authenticate: RequestHandler,
  roomController: ReturnType<typeof createRoomController>,
) {
  const router = express.Router();
  router.use(authenticate);

  router.get('/', roomController.getLobby);
  router.post('/', roomController.createRoom);
  router.get('/knowledge-feed', roomController.getKnowledgeFeed);
  router.post('/:roomId/join', roomController.joinRoom);
  router.post('/:roomId/leave', roomController.leaveRoom);
  router.post('/:roomId/close', roomController.closeRoom);

  return router;
}
