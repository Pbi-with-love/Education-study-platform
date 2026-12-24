import pino from 'pino';
const logger = pino({ level: 'silent' });
import { once } from 'node:events';
import express from 'express';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import { createClient } from 'redis';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { api, db, error, register, str } from '../../helpers/fixtures.ts';
import { redisUrl } from '../../helpers/env.ts';
import { createIdentityModule } from '../../../src/modules/identity/index.ts';
import { createRedis } from '../../../src/platform/redis.ts';
import { errorHandler } from '../../../src/platform/http.ts';

const redis = createClient({ url: redisUrl });
beforeAll(async () => { await redis.connect(); });
afterAll(async () => { await redis.quit(); });

const cookie = (res: Response): string => res.headers['set-cookie'][0].split(';')[0];
const jti = (value: string) => (jwt.decode(value.split('=')[1]) as { jti: string }).jti;
const key = (value: string) => 'refresh:' + jti(value);
const refresh = (value: string) => api.post('/api/auth/refresh').set('Cookie', value);
const logout = (value: string) => api.post('/api/auth/logout').set('Cookie', value).expect(200);
const invalid = error('Refresh session is no longer valid.');

async function live(userId: string) {
  const keys = await redis.keys('refresh:*');
  const values = await Promise.all(keys.map((name) => redis.get(name)));
  return keys.filter((_, i) => values[i] === userId);
}

async function account() {
  const { res, user } = await register();
  return { user, first: cookie(res) };
}

async function refused(value: string, body: object = invalid) {
  const res = await refresh(value).expect(401, body);
  expect(res.headers['set-cookie'][0]).toMatch(/^refresh_token=;/);
}

test('for 10 s the old token gets the same successor and a new access token', async () => {
  const { user, first } = await account();
  const next = cookie(await refresh(first).expect(200));
  expect(jti(next)).not.toBe(jti(first));
  expect(await redis.get(key(first))).toBe('next:' + jti(next));
  const ttl = await redis.pTTL(key(first));
  expect(ttl).toBeGreaterThan(0);
  expect(ttl).toBeLessThanOrEqual(10_000);
  expect(await redis.ttl(key(next))).toBeGreaterThan(6 * 24 * 60 * 60);
  for (let i = 0; i < 2; i++) {
    const res = await refresh(first).expect(200);
    expect(res.body).toEqual({ ok: true, accessToken: str, user: expect.objectContaining({ id: user.id }) });
    await api.get('/api/auth/me').set('Authorization', 'Bearer ' + res.body.accessToken).expect(200);
    expect(res.headers['set-cookie'][0]).toMatch(/^refresh_token=[^;]+; Max-Age=604800;/);
    expect(jti(cookie(res))).toBe(jti(next));
  }
  expect(await live(user.id)).toEqual([key(next)]);
  // Repeats do not push the end of the grace further out.
  expect(await redis.pTTL(key(first))).toBeLessThanOrEqual(ttl);
});

test('the grace ends once the successor has been used', async () => {
  const { user, first } = await account();
  const second = cookie(await refresh(first).expect(200));
  const third = cookie(await refresh(second).expect(200));
  await refused(first);
  expect(jti(cookie(await refresh(second).expect(200)))).toBe(jti(third));
  expect(await live(user.id)).toEqual([key(third)]);
});

test('the grace ends once the successor has been logged out', async () => {
  const { user, first } = await account();
  const next = cookie(await refresh(first).expect(200));
  await refresh(first).expect(200);
  await logout(next);
  await refused(first);
  expect(await live(user.id)).toEqual([]);
});

test('after the grace the old token is refused and the successor still works', async () => {
  const { first } = await account();
  const next = cookie(await refresh(first).expect(200));
  expect(await redis.expire(key(first), 0)).toBeTruthy();
  await refused(first);
  await refresh(next).expect(200);
});

test('ten parallel refreshes with one token end in one successor', async () => {
  const { user, first } = await account();
  const results = await Promise.all(Array.from({ length: 10 }, () => refresh(first)));
  expect(results.map((res) => res.status)).toEqual(Array(10).fill(200));
  const successors = new Set(results.map((res) => jti(cookie(res))));
  expect(successors.size).toBe(1);
  expect(await live(user.id)).toEqual(['refresh:' + [...successors][0]]);
});

test('logging out with a token in its grace ends its successor', async () => {
  const { user, first } = await account();
  const next = cookie(await refresh(first).expect(200));
  await logout(first);
  await refused(next);
  await refused(first);
  expect(await live(user.id)).toEqual([]);
});

test('a deleted user gets no session in the grace', async () => {
  const { user, first } = await account();
  await refresh(first).expect(200);
  await db.query('DELETE FROM users WHERE id=$1', [user.id]);
  await refused(first, error('User not found.'));
});

test('with Redis down both tokens get 500 and keep the cookie', async () => {
  const { first } = await account();
  const next = cookie(await refresh(first).expect(200));
  const { config } = await import('../../../src/platform/config.ts');
  const ensure = createRedis(redisUrl, logger);
  let down = true;
  const { authRoutes } = createIdentityModule({ logger,
    pool: db, config,
    ensureRedis: async () => {
      if (down) throw Error('Redis unavailable');
      return ensure();
    },
  });
  const server = express().use(cookieParser(), authRoutes, errorHandler(logger)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const post = (value: string) => request(server).post('/refresh').set('Cookie', value);
  try {
    for (const value of [first, next]) {
      const res = await post(value).expect(500);
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    down = false;
    expect(jti(cookie(await post(first).expect(200)))).toBe(jti(next));
  } finally {
    server.close();
    await ensure.close?.();
  }
});
