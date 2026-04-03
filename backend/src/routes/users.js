import express from 'express';
import { authenticate } from '../middleware/authenticate.js';
import * as userController from '../controllers/userController.js';

const router = express.Router();
router.use(authenticate);

router.get('/profile', userController.getProfile);
router.put('/profile', userController.updateProfile);
router.get('/metrics', userController.getMetrics);
router.get('/skill-tree', userController.getSkillTree);
router.get('/feed', userController.getFeed);
router.get('/last-session', userController.getLastSession);
router.get('/achievements', userController.getAchievements);

export default router;
