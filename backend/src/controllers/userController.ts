import type { RequestHandler } from 'express';
import type { UserService } from '../services/userService.ts';

export function createUserController(userService: UserService) {
  const getMetrics: RequestHandler = async (req, res, next) => {
    try {
      const result = await userService.getUserMetrics(req.user.id);
      res.json(result);
    } catch (e) {
      next(e);
    }
  };

  const getSkillTree: RequestHandler = async (req, res, next) => {
    try {
      const result = await userService.getSkillTree(req.user.id);
      res.json(result);
    } catch (e) {
      next(e);
    }
  };

  const getFeed: RequestHandler = async (req, res, next) => {
    try {
      const result = await userService.getUserFeed(req.user.id);
      res.json(result);
    } catch (e) {
      next(e);
    }
  };

  const getLastSession: RequestHandler = async (req, res, next) => {
    try {
      const result = await userService.getLastSession(req.user.id);
      res.json(result);
    } catch (e) {
      next(e);
    }
  };

  const getAchievements: RequestHandler = async (req, res, next) => {
    try {
      const result = await userService.getUserAchievements(req.user.id);
      res.json(result);
    } catch (e) {
      next(e);
    }
  };

  return { getMetrics, getSkillTree, getFeed, getLastSession, getAchievements };
}
