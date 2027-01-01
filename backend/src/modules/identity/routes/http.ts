import { Router, type ErrorRequestHandler, type RequestHandler, type Response } from 'express';
import jwt from 'jsonwebtoken';
import type { createOnboardingService } from '../services/onboarding.ts';
import { deleteAccountSchema, onboardingSchema, refreshSchema, loginSchema, registerSchema, updateProfileSchema } from '@nexus/contracts';
import { AppError } from '../../../platform/appError.ts';
import type { createRedis } from '../../../platform/redis.ts';
import { createLoginLimit } from '../cache/loginLimit.ts';
import { route, validate } from '../../../platform/http.ts';
import type { createProfileService } from '../services/profile.ts';
import { REFRESH_TTL_SECONDS } from '../cache/tokens.ts';
import type { AuthService } from '../services/service.ts';
import type { AccountService } from '../services/account.ts';
import { hallUnavailable, type HallPreferencesService } from '../services/hallPreferences.ts';
import { createHallPreferencesRoutes } from './hallPreferences.http.ts';
function createAuthenticate(auth: AuthService, unavailable?: (userId: string) => void): RequestHandler {
  return async (req, _res, next) => {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return next(new AppError('UNAUTHENTICATED', 'Access token is required.'));
    try {
      const user = await auth.authenticate(token, unavailable);
      if (!user) return next(new AppError('UNAUTHENTICATED', 'User not found.'));
      req.user = user;
      next();
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) return next(new AppError('UNAUTHENTICATED'));
      next(error instanceof AppError || !unavailable ? error : hallUnavailable());
    }
  };
}

export function createHttp(
  auth: AuthService,
  profile: ReturnType<typeof createProfileService> & { onboarding: ReturnType<typeof createOnboardingService> },
  secure: boolean,
  ensureRedis: ReturnType<typeof createRedis>,
  logger?: import('../../../platform/logger.ts').Logger,
  account?: AccountService,
  hallPreferences?: HallPreferencesService,
) {
  const limitLogin = createLoginLimit(ensureRedis, Date.now, logger);
  const authenticate = createAuthenticate(auth);
  const authRoutes = Router(),
    userRoutes = Router();
  const cookie = 'refresh_token';
  const options = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/api/auth' };
  function send(
    res: Response,
    { refreshToken, ...result }: Awaited<ReturnType<AuthService['loginUser']>>,
  ) {
    if (refreshToken) res.cookie(cookie, refreshToken, { ...options, maxAge: REFRESH_TTL_SECONDS * 1000 });
    else if (res.req.cookies?.[cookie] !== undefined) res.clearCookie(cookie, options);
    res.json(result);
  }
  authRoutes.post(
    '/register',
    validate(registerSchema),
    route(async (req, res) => {
      const result = await auth.registerUser(req.body);
      send(res.status(201), result);
    }),
  );
  authRoutes.post(
    '/login',
    validate(loginSchema),
    route(async (req, res) => {
      // shortcut: set Express "trust proxy" when deployed behind a proxy (spec 029).
      send(res, await limitLogin(req.ip ?? 'unknown', () => auth.loginUser(req.body)));
    }),
  );
  const clearInvalidCookie: ErrorRequestHandler = (error, _req, res, next) => {
    if (error instanceof jwt.JsonWebTokenError || (error instanceof AppError && error.status === 401))
      res.clearCookie(cookie, options);
    next(error);
  };
  authRoutes.post(
    '/refresh',
    route(async (req, res) => send(res, await auth.refreshUserToken(req.cookies?.[cookie], refreshSchema.safeParse(req.body).data?.timeZone))),
    clearInvalidCookie,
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
  userRoutes.get('/onboarding', route(async (req, res) => res.json(await profile.onboarding.get(req.user.id))));
  userRoutes.put('/onboarding', validate(onboardingSchema),
    route(async (req, res) => res.json(await profile.onboarding.put(req.user.id, req.body))));
  userRoutes.put(
    '/profile',
    validate(updateProfileSchema),
    route(async (req, res) => res.json(await profile.updateUserProfile(req.user.id, req.body))),
  );
  if (account) {
    userRoutes.get('/me/export', route(async (req, res) => {
      const data = await account.exportData(req.user.id);
      res.set('Cache-Control', 'no-store').attachment('nexus-data.json').json(data);
    }));
    userRoutes.delete('/me', validate(deleteAccountSchema), route(async (req, res) => {
      // A wrong password counts against the same limit as a failed login.
      await limitLogin(req.ip ?? 'unknown', () => account.deleteAccount(req.user.id, req.body.password));
      res.clearCookie(cookie, options);
      res.json({ ok: true });
    }));
  }
  const hallRoutes = hallPreferences && createHallPreferencesRoutes(hallPreferences,
    createAuthenticate(auth, hallPreferences.unavailable));
  return { authenticate, authRoutes, userRoutes, hallRoutes,
    authenticateHall: (unavailable: (userId: string) => void) => createAuthenticate(auth, unavailable) };
}
