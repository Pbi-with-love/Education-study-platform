import * as userService from '../services/userService.js';

export async function getProfile(req, res, next) {
  try {
    const result = await userService.getUserProfile(req.user.id);
    res.json(result);
  } catch (e) {
    if (e.status === 404) return res.status(404).json({ ok: false, message: e.message });
    next(e);
  }
}

export async function updateProfile(req, res, next) {
  try {
    const result = await userService.updateUserProfile(req.user.id, req.body);
    res.json(result);
  } catch (e) {
    if (e.status === 404) return res.status(404).json({ ok: false, message: e.message });
    if (e.status === 409) return res.status(409).json({ ok: false, message: e.message });
    next(e);
  }
}

export async function getMetrics(req, res, next) {
  try {
    const result = await userService.getUserMetrics(req.user.id);
    res.json(result);
  } catch (e) {
    next(e);
  }
}

export async function getSkillTree(req, res, next) {
  try {
    const result = await userService.getSkillTree(req.user.id);
    res.json(result);
  } catch (e) {
    next(e);
  }
}

export async function getFeed(req, res, next) {
  try {
    const result = await userService.getUserFeed(req.user.id);
    res.json(result);
  } catch (e) {
    next(e);
  }
}

export async function getLastSession(req, res, next) {
  try {
    const result = await userService.getLastSession(req.user.id);
    res.json(result);
  } catch (e) {
    next(e);
  }
}

export async function getAchievements(req, res, next) {
  try {
    const result = await userService.getUserAchievements(req.user.id);
    res.json(result);
  } catch (e) {
    next(e);
  }
}
