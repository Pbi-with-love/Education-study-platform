import type { RequestHandler } from 'express';
import type { AuthService } from '../services/authService.ts';
import { HttpError } from '../platform/httpError.ts';
export function createAuthController(authService: AuthService) {
  const register: RequestHandler = async (req, res, next) => {
    try {
      const result = await authService.registerUser(res, req.body || {});
      return res.status(201).json(result);
    } catch (e) {
      if (e instanceof HttpError && e.status === 400)
        return res.status(400).json({ ok: false, message: e.message });
      if (e instanceof HttpError && e.status === 409)
        return res.status(409).json({ ok: false, message: e.message });
      return next(e);
    }
  };

  const login: RequestHandler = async (req, res, next) => {
    try {
      const result = await authService.loginUser(res, req.body || {});
      return res.json(result);
    } catch (e) {
      if (e instanceof HttpError && e.status === 400)
        return res.status(400).json({ ok: false, message: e.message });
      if (e instanceof HttpError && e.status === 401)
        return res.status(401).json({ ok: false, message: e.message });
      return next(e);
    }
  };

  const refresh: RequestHandler = async (req, res, next) => {
    try {
      const result = await authService.refreshUserToken(req, res);
      return res.json(result);
    } catch (e) {
      authService.clearRefreshCookie(res);
      if (e instanceof HttpError && e.status === 401)
        return res.status(401).json({ ok: false, message: e.message });
      return next(e);
    }
  };

  const me: RequestHandler = async (req, res, next) => {
    try {
      const result = await authService.getMe(req.user);
      return res.json(result);
    } catch (e) {
      return next(e);
    }
  };

  const logout: RequestHandler = async (req, res, next) => {
    try {
      const result = await authService.logoutUser(req, res);
      return res.json(result);
    } catch (e) {
      return next(e);
    }
  };

  return { register, login, refresh, me, logout };
}
