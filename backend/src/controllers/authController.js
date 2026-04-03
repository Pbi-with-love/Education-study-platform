import * as authService from '../services/authService.js';

export async function register(req, res, next) {
  try {
    const result = await authService.registerUser(res, req.body || {});
    return res.status(201).json(result);
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ ok: false, message: e.message });
    if (e.status === 409) return res.status(409).json({ ok: false, message: e.message });
    return next(e);
  }
}

export async function login(req, res, next) {
  try {
    const result = await authService.loginUser(res, req.body || {});
    return res.json(result);
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ ok: false, message: e.message });
    if (e.status === 401) return res.status(401).json({ ok: false, message: e.message });
    return next(e);
  }
}

export async function refresh(req, res, next) {
  try {
    const result = await authService.refreshUserToken(req, res);
    return res.json(result);
  } catch (e) {
    authService.clearRefreshCookie(res);
    if (e.status === 401) return res.status(401).json({ ok: false, message: e.message });
    return next(e);
  }
}

export async function me(req, res, next) {
  try {
    const result = await authService.getMe(req.user);
    return res.json(result);
  } catch (e) {
    return next(e);
  }
}

export async function logout(req, res, next) {
  try {
    const result = await authService.logoutUser(req, res);
    return res.json(result);
  } catch (e) {
    return next(e);
  }
}
