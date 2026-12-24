import type { RequestHandler } from 'express';

import type { AuthService } from '../services/authService.ts';
export function createAuthenticate(auth: AuthService): RequestHandler {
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
    } catch (error) {
      return res.status(401).json({
        ok: false,
        message: 'Invalid or expired access token.',
      });
    }
  };
}
