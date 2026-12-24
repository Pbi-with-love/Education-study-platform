import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

import type { config as settings } from '../../platform/config.ts';
import { withDeadline, type createRedis } from '../../platform/redis.ts';
export const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 7;
type Identity = { id: string; email: string; username: string };
export function createTokens({
  config,
  ensureRedis,
}: {
  config: Pick<typeof settings, 'jwtAccessSecret' | 'jwtRefreshSecret'>;
  ensureRedis: ReturnType<typeof createRedis>;
}) {
  const ACCESS_TTL_SECONDS = 60 * 15;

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

    await withDeadline(client, client.set(`refresh:${jti}`, user.id, {
      EX: REFRESH_TTL_SECONDS,
    }));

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
    await withDeadline(client, client.del(`refresh:${jti}`));
  }

  async function findRefreshSession(jti: string) {
    const client = await ensureRedis();
    return withDeadline(client, client.get(`refresh:${jti}`));
  }

  return {
    signAccessToken,
    issueRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
    revokeRefreshTokenByJti,
    findRefreshSession,
  };
}
export type Tokens = ReturnType<typeof createTokens>;
