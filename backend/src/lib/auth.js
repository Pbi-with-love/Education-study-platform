import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ensureRedis } from '../redis.js';

const ACCESS_TTL_SECONDS = 60 * 15;
const REFRESH_TTL_SECONDS = 60 * 60 * 24 * 7;
const REFRESH_COOKIE_NAME = 'refresh_token';

function getRequiredEnv(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

function getAccessSecret() {
  return getRequiredEnv('JWT_ACCESS_SECRET');
}

function getRefreshSecret() {
  return getRequiredEnv('JWT_REFRESH_SECRET');
}

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      username: user.username,
      type: 'access',
    },
    getAccessSecret(),
    { expiresIn: ACCESS_TTL_SECONDS },
  );
}

export async function issueRefreshToken(user) {
  const client = await ensureRedis();
  const jti = crypto.randomUUID();

  const token = jwt.sign(
    {
      sub: user.id,
      jti,
      type: 'refresh',
    },
    getRefreshSecret(),
    { expiresIn: REFRESH_TTL_SECONDS },
  );

  await client.set(`refresh:${jti}`, user.id, {
    EX: REFRESH_TTL_SECONDS,
  });

  return token;
}

export function verifyAccessToken(token) {
  return jwt.verify(token, getAccessSecret());
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, getRefreshSecret());
}

export async function revokeRefreshTokenByJti(jti) {
  const client = await ensureRedis();
  await client.del(`refresh:${jti}`);
}

export async function findRefreshSession(jti) {
  const client = await ensureRedis();
  return client.get(`refresh:${jti}`);
}

export function getRefreshCookieOptions() {
  const isProduction = process.env.NODE_ENV === 'production';

  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    path: '/api/auth',
    maxAge: REFRESH_TTL_SECONDS * 1000,
  };
}

export function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    ...getRefreshCookieOptions(),
  });
}

export function setRefreshCookie(res, token) {
  res.cookie(REFRESH_COOKIE_NAME, token, getRefreshCookieOptions());
}

export function getRefreshCookieName() {
  return REFRESH_COOKIE_NAME;
}
