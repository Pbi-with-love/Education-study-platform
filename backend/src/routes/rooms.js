import express from 'express';
import { authenticate } from '../middleware/authenticate.js';
import * as roomController from '../controllers/roomController.js';

const router = express.Router();
router.use(authenticate);

router.get('/', roomController.getLobby);
router.post('/', roomController.createRoom);
router.get('/knowledge-feed', roomController.getKnowledgeFeed);
router.post('/:roomId/join', roomController.joinRoom);
router.post('/:roomId/leave', roomController.leaveRoom);
router.post('/:roomId/close', roomController.closeRoom);

export default router;
