import type { AuthRepository } from '../repositories/authRepository.ts';
import { HttpError } from '../platform/httpError.ts';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import type { Tokens } from '../lib/auth.ts';
import type { AuthRow } from '../repositories/authRepository.ts';
type Credentials = { email?: string; password?: string; username?: string; displayName?: string };

export function createAuthService({ repo, tokens }: { repo: AuthRepository; tokens: Tokens }) {
  const {
    verifyAccessToken,
    clearRefreshCookie,
    findRefreshSession,
    getRefreshCookieName,
    issueRefreshToken,
    revokeRefreshTokenByJti,
    setRefreshCookie,
    signAccessToken,
    verifyRefreshToken,
  } = tokens;
  function sanitizeUser(row: AuthRow) {
    return {
      id: row.id,
      email: row.email,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_url,
      headline: row.headline,
      level: row.level,
    };
  }

  async function getUserWithProfileByEmail(email: string) {
    const result = await repo.byEmail(email);

    return result.rows[0] || null;
  }

  async function getUserWithProfileById(userId: string) {
    const result = await repo.byId(userId);

    return result.rows[0] || null;
  }

  function makeUsernameSeed(email: string) {
    const base =
      email
        .split('@')[0]
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 20) || 'learner';
    return `${base}_${crypto.randomUUID().slice(0, 6)}`;
  }

  async function registerUser(res: Response, { email, password, username, displayName }: Credentials) {
    if (!email || !password) {
      throw new HttpError('Email and password are required.', 400);
    }

    if (String(password).length < 8) {
      throw new HttpError('Password must be at least 8 characters.', 400);
    }

    const fullUser = await repo.transaction(async (client) => {
      const existingUser = await client.existingEmail(email);

      if (existingUser.rows.length > 0) {
        throw new HttpError('Email is already registered.', 409);
      }

      const safeUsername = (username || makeUsernameSeed(email)).trim().toLowerCase();
      const usernameExists = await client.existingUsername(safeUsername);

      if (usernameExists.rows.length > 0) {
        throw new HttpError('Username is already taken.', 409);
      }

      const passwordHash = await bcrypt.hash(password, 12);

      const userInsert = await client.insertUser(email, passwordHash);

      const user = userInsert.rows[0];

      const profileInsert = await client.insertProfile(
        user.id,
        safeUsername,
        displayName || safeUsername,
        'Future-ready learner',
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${safeUsername}`,
      );

      await client.insertSettings(user.id);

      return {
        ...user,
        ...profileInsert.rows[0],
      };
    });
    const accessToken = signAccessToken({
      id: fullUser.id,
      email: fullUser.email,
      username: fullUser.username,
    });
    const refreshToken = await issueRefreshToken({
      id: fullUser.id,
      email: fullUser.email,
      username: fullUser.username,
    });

    setRefreshCookie(res, refreshToken);

    return {
      ok: true,
      accessToken,
      user: sanitizeUser(fullUser),
    };
  }
  async function loginUser(res: Response, { email, password }: Credentials) {
    if (!email || !password) {
      throw new HttpError('Email and password are required.', 400);
    }

    const user = await getUserWithProfileByEmail(email);

    if (!user?.password_hash) {
      throw new HttpError('Invalid credentials.', 401);
    }

    const isValidPassword = await bcrypt.compare(password, user.password_hash);

    if (!isValidPassword) {
      throw new HttpError('Invalid credentials.', 401);
    }

    await repo.touch(user.id);

    const accessToken = signAccessToken({
      id: user.id,
      email: user.email,
      username: user.username,
    });
    const refreshToken = await issueRefreshToken({
      id: user.id,
      email: user.email,
      username: user.username,
    });

    setRefreshCookie(res, refreshToken);

    return {
      ok: true,
      accessToken,
      user: sanitizeUser(user),
    };
  }

  async function refreshUserToken(req: Request, res: Response) {
    const refreshToken = req.cookies?.[getRefreshCookieName()];

    if (!refreshToken) {
      throw new HttpError('Refresh token is required.', 401);
    }

    const payload = verifyRefreshToken(refreshToken);
    const storedUserId = await findRefreshSession(payload.jti);

    if (!storedUserId || storedUserId !== payload.sub) {
      clearRefreshCookie(res);
      throw new HttpError('Refresh session is no longer valid.', 401);
    }

    await revokeRefreshTokenByJti(payload.jti);

    const user = await getUserWithProfileById(payload.sub);

    if (!user) {
      clearRefreshCookie(res);
      throw new HttpError('User not found.', 401);
    }

    const accessToken = signAccessToken({
      id: user.id,
      email: user.email,
      username: user.username,
    });
    const nextRefreshToken = await issueRefreshToken({
      id: user.id,
      email: user.email,
      username: user.username,
    });

    setRefreshCookie(res, nextRefreshToken);

    return {
      ok: true,
      accessToken,
      user: sanitizeUser(user),
    };
  }

  async function logoutUser(req: Request, res: Response) {
    const refreshToken = req.cookies?.[getRefreshCookieName()];

    if (refreshToken) {
      try {
        const payload = verifyRefreshToken(refreshToken);
        await revokeRefreshTokenByJti(payload.jti);
      } catch (error) {
        // Ignore invalid refresh token during logout.
      }
    }

    clearRefreshCookie(res);

    return { ok: true, message: 'Logged out successfully.' };
  }

  async function getMe(user: AuthRow) {
    return { ok: true, user: sanitizeUser(user) };
  }

  async function authenticate(token: string) {
    const payload = verifyAccessToken(token);
    const result = await repo.activeUser(payload.sub);

    return result.rows[0];
  }
  return { registerUser, loginUser, refreshUserToken, logoutUser, getMe, clearRefreshCookie, authenticate };
}
export type AuthService = ReturnType<typeof createAuthService>;
