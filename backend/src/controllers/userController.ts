import type { RequestHandler } from 'express';
import type { UserService } from '../services/userService.ts';
import { HttpError } from '../platform/httpError.ts';
export function createUserController(userService: UserService) {
  const getProfile: RequestHandler = async (req, res, next) => {
    try {
      const result = await userService.getUserProfile(req.user.id);
      res.json(result);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404)
        return res.status(404).json({ ok: false, message: e.message });
      next(e);
    }
  };

  const updateProfile: RequestHandler = async (req, res, next) => {
    try {
      const result = await userService.updateUserProfile(req.user.id, req.body);
      res.json(result);
    } catch (e) {
      if (e instanceof HttpError && e.status === 404)
        return res.status(404).json({ ok: false, message: e.message });
      if (e instanceof HttpError && e.status === 409)
        return res.status(409).json({ ok: false, message: e.message });
      next(e);
    }
  };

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

  return { getProfile, updateProfile, getMetrics, getSkillTree, getFeed, getLastSession, getAchievements };
}
