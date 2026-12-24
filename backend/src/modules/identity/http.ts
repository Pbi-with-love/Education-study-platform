import type { RequestHandler } from 'express';

import type { AuthService } from './service.ts';
function createAuthenticate(auth: AuthService): RequestHandler {
  return async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization || '';
      const [, token] = authHeader.split(' ');

      if (!token) {
        return res.status(401).json({
          ok: false,
          message: 'Access token is required.',
        });
      }

      const user = await auth.authenticate(token);
      if (!user) {
        return res.status(401).json({
          ok: false,
          message: 'User not found.',
        });
      }

      req.user = user;
      return next();
    } catch {
      return res.status(401).json({
        ok: false,
        message: 'Invalid or expired access token.',
      });
    }
  };
}

import { Router, type Response } from 'express';
import { route } from '../../platform/http.ts';
import type { createProfileService } from './profile.ts';
import { REFRESH_TTL_SECONDS } from './tokens.ts';
export function createHttp(
  auth: AuthService,
  profile: ReturnType<typeof createProfileService>,
  secure: boolean,
) {
  const authenticate = createAuthenticate(auth);
  const authRoutes = Router(),
    userRoutes = Router();
  const cookie = 'refresh_token';
  const options = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/api/auth' };
  function send(
    res: Response,
    { refreshToken, ...result }: Awaited<ReturnType<AuthService['loginUser']>>,
  ) {
    res.cookie(cookie, refreshToken, { ...options, maxAge: REFRESH_TTL_SECONDS * 1000 });
    res.json(result);
  }
  authRoutes.post(
    '/register',
    route(async (req, res) => {
      const result = await auth.registerUser(req.body || {});
      send(res.status(201), result);
    }),
  );
  authRoutes.post(
    '/login',
    route(async (req, res) => send(res, await auth.loginUser(req.body || {}))),
  );
  authRoutes.post(
    '/refresh',
    route(async (req, res) => {
      try {
        send(res, await auth.refreshUserToken(req.cookies?.[cookie]));
      } catch (error) {
        res.clearCookie(cookie, options);
        throw error;
      }
    }),
  );
  authRoutes.post(
    '/logout',
    route(async (req, res) => {
      const result = await auth.logoutUser(req.cookies?.[cookie]);
      res.clearCookie(cookie, options);
      res.json(result);
    }),
  );
  authRoutes.get(
    '/me',
    authenticate,
    route(async (req, res) => res.json(await auth.getMe(req.user))),
  );
  userRoutes.put(
    '/profile',
    route(async (req, res) => res.json(await profile.updateUserProfile(req.user.id, req.body))),
  );
  return { authenticate, authRoutes, userRoutes };
}
