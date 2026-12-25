import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

import type { config as settings } from '../../../platform/config.ts';
import { withDeadline, type createRedis } from '../../../platform/redis.ts';
export const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 7;
const REFRESH_GRACE_SECONDS = 10;
type Identity = { id: string; email: string; username: string };

// One script, so two requests with one token cannot start two chains.
const rotateScript = `
local value = redis.call('GET', KEYS[1])
if value == ARGV[1] then
  redis.call('SET', KEYS[1], 'next:' .. ARGV[2], 'EX', ARGV[3])
  redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[4])
  return ARGV[2]
end
if value and string.sub(value, 1, 5) == 'next:' then
  local successor = string.sub(value, 6)
  if redis.call('GET', 'refresh:' .. successor) == ARGV[1] then return successor end
end
return false`;

// A token in its grace takes its unused successor with it.
const revokeScript = `
local value = redis.call('GET', KEYS[1])
redis.call('DEL', KEYS[1])
if value and string.sub(value, 1, 5) == 'next:' then
  local key = 'refresh:' .. string.sub(value, 6)
  local successor = redis.call('GET', key)
  if successor and string.sub(successor, 1, 5) ~= 'next:' then redis.call('DEL', key) end
end`;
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

  function signRefreshToken(user: Pick<Identity, 'id'>, jti: string) {
    return jwt.sign({ sub: user.id, jti, type: 'refresh' }, config.jwtRefreshSecret, {
      expiresIn: REFRESH_TTL_SECONDS,
    });
  }

  async function issueRefreshToken(user: Identity) {
    const client = await ensureRedis();
    const jti = crypto.randomUUID();
    await withDeadline(client, client.set(`refresh:${jti}`, user.id, {
      EX: REFRESH_TTL_SECONDS,
    }));
    return signRefreshToken(user, jti);
  }

  /** The successor of a refresh session, created on first use; null when the session is over. */
  async function rotate(jti: string, userId: string) {
    const client = await ensureRedis();
    const next = crypto.randomUUID();
    const successor = await withDeadline(client, client.eval(rotateScript, {
      keys: [`refresh:${jti}`, `refresh:${next}`],
      arguments: [userId, next, String(REFRESH_GRACE_SECONDS), String(REFRESH_TTL_SECONDS)],
    }));
    return typeof successor === 'string' ? successor : null;
  }

  function verifyAccessToken(token: string) {
    return jwt.verify(token, config.jwtAccessSecret) as { sub: string };
  }

  function verifyRefreshToken(token: string) {
    return jwt.verify(token, config.jwtRefreshSecret) as { sub: string; jti: string };
  }

  async function revokeRefreshTokenByJti(jti: string) {
    const client = await ensureRedis();
    await withDeadline(client, client.eval(revokeScript, { keys: [`refresh:${jti}`] }));
  }

  async function findRefreshSession(jti: string) {
    const client = await ensureRedis();
    return withDeadline(client, client.get(`refresh:${jti}`));
  }

  return {
    signAccessToken,
    signRefreshToken,
    issueRefreshToken,
    rotate,
    verifyAccessToken,
    verifyRefreshToken,
    revokeRefreshTokenByJti,
    findRefreshSession,
  };
}
export type Tokens = ReturnType<typeof createTokens>;
