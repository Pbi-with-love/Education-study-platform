import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import type { config as settings } from '../platform/config.ts';
import type { createRedis } from '../platform/redis.ts';
type Identity = { id: string; email: string; username: string };
export function createTokens({
  config,
  ensureRedis,
}: {
  config: Pick<typeof settings, 'jwtAccessSecret' | 'jwtRefreshSecret' | 'nodeEnv'>;
  ensureRedis: ReturnType<typeof createRedis>;
}) {
  const ACCESS_TTL_SECONDS = 60 * 15;
  const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 7;
  const REFRESH_COOKIE_NAME = 'refresh_token';

  function signAccessToken(user: Identity) {
    return jwt.sign(
      {
        sub: user.id,
        email: user.email,
        username: user.username,
        type: 'access',
      },
      config.jwtAccessSecret,
      { expiresIn: ACCESS_TTL_SECONDS },
    );
  }

  async function issueRefreshToken(user: Identity) {
    const client = await ensureRedis();
    const jti = crypto.randomUUID();

    const token = jwt.sign(
      {
        sub: user.id,
        jti,
        type: 'refresh',
      },
      config.jwtRefreshSecret,
      { expiresIn: REFRESH_TTL_SECONDS },
    );

    await client.set(`refresh:${jti}`, user.id, {
      EX: REFRESH_TTL_SECONDS,
    });

    return token;
  }

  function verifyAccessToken(token: string) {
    return jwt.verify(token, config.jwtAccessSecret) as { sub: string };
  }

  function verifyRefreshToken(token: string) {
    return jwt.verify(token, config.jwtRefreshSecret) as { sub: string; jti: string };
  }

  async function revokeRefreshTokenByJti(jti: string) {
    const client = await ensureRedis();
    await client.del(`refresh:${jti}`);
  }

  async function findRefreshSession(jti: string) {
    const client = await ensureRedis();
    return client.get(`refresh:${jti}`);
  }

  function getRefreshCookieOptions() {
    const isProduction = config.nodeEnv === 'production';

    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: isProduction,
      path: '/api/auth',
    };
  }

  function clearRefreshCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions());
  }

  function setRefreshCookie(res: Response, token: string) {
    res.cookie(REFRESH_COOKIE_NAME, token, {
      ...getRefreshCookieOptions(),
      maxAge: REFRESH_TTL_SECONDS * 1000,
    });
  }

  function getRefreshCookieName() {
    return REFRESH_COOKIE_NAME;
  }
  return {
    signAccessToken,
    issueRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
    revokeRefreshTokenByJti,
    findRefreshSession,
    clearRefreshCookie,
    setRefreshCookie,
    getRefreshCookieName,
  };
}
export type Tokens = ReturnType<typeof createTokens>;
